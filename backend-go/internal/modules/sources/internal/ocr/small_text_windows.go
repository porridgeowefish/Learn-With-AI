//go:build windows

package ocr

import (
	"bytes"
	"context"
	"image"
	"image/draw"
	"image/png"
	"strconv"
	"strings"

	"golang.org/x/text/encoding/simplifiedchinese"
)

// Only accept entire captions composed of unambiguous, locally rendered
// glyphs. A changed stroke, a hole, a missing character or mixed layout
// sends the original picture to Windows OCR without splicing in guesses.
type glyphTable map[string]rune
type localFont struct {
	size   int
	bitmap bool
}

type inkStyle uint8

const (
	smoothInk inkStyle = iota
	bitmapInk
	screenInk
)

func (s *localSession) readSmallText(ctx context.Context, data []byte) string {
	img, lines, style := smallTextLines(data)
	if len(lines) == 0 {
		return ""
	}
	var text []string
	for _, line := range lines {
		var recognized string
		if style == screenInk {
			recognized = s.matchScreen(ctx, img, line)
		} else {
			recognized = s.matchLine(ctx, img, line, style == bitmapInk)
		}
		if recognized == "" {
			return ""
		}
		text = append(text, recognized)
	}
	return strings.Join(text, "\n")
}

func smallTextLines(data []byte) (*image.Gray, []image.Rectangle, inkStyle) {
	cfg, kind, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || kind != "png" && kind != "jpeg" || cfg.Width > 1600 || cfg.Height > 640 || cfg.Width*cfg.Height > 400000 || bytes.Contains(data, []byte("Exif\x00\x00")) {
		return nil, nil, smoothInk
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, nil, smoothInk
	}
	pic := image.NewRGBA(src.Bounds())
	draw.Draw(pic, pic.Rect, src, image.Point{}, draw.Src)
	if kind == "png" {
		if img := screenMask(pic); img != nil {
			return img, captionBounds(img), screenInk
		}
	}
	img := image.NewGray(pic.Rect)
	// Use the strongest channel for colored ink on white. Normalize
	// foreground contrast before comparing the local glyphs.
	minimum := byte(255)
	var black, white int
	for i := range img.Pix {
		p := pic.Pix[i*4:][:4]
		if p[3] != 255 {
			return nil, nil, smoothInk
		}
		v := min(p[0], p[1], p[2])
		img.Pix[i] = v
		minimum = min(minimum, v)
		if v == 0 {
			black++
		} else if v == 255 {
			white++
		}
	}
	if minimum > 128 || white < len(img.Pix)/3 {
		return nil, nil, smoothInk
	}
	style := smoothInk
	if black+white == len(img.Pix) {
		style = bitmapInk
	}
	if minimum != 0 {
		for i, v := range img.Pix {
			img.Pix[i] = byte((int(v-minimum)*255 + int(255-minimum)/2) / int(255-minimum))
		}
	}
	return img, captionBounds(img), style
}

func captionBounds(img *image.Gray) []image.Rectangle {
	var lines []image.Rectangle
	var row image.Rectangle
	for y := 0; y < img.Rect.Dy(); y++ {
		left, right := img.Rect.Dx(), 0
		for x, v := range img.Pix[y*img.Stride : (y+1)*img.Stride] {
			if v < 220 {
				left = min(left, x)
				right = x + 1
			}
		}
		if right > left {
			row = row.Union(image.Rect(left, y, right, y+1))
			if row.Dy() > 22 {
				return nil
			}
		} else if !row.Empty() {
			lines = append(lines, row)
			row = image.Rectangle{}
		}
	}
	if !row.Empty() {
		lines = append(lines, row)
	}
	return lines
}

func (s *localSession) matchLine(ctx context.Context, img *image.Gray, bounds image.Rectangle, bitmap bool) string {
	// A glyph may leave up to two blank columns at either edge. Prefer an
	// already available font, then the closest fit to the complete row.
	var candidates []int
	for margin := 0; margin <= 4; margin++ {
		for _, size := range []int{bounds.Dy() + 1, bounds.Dy(), bounds.Dy() - 1, bounds.Dy() + 2} {
			if size < 9 || size > 20 || bounds.Dx()+margin < 4*size || (bounds.Dx()+margin)%size != 0 {
				continue
			}
			if table, ok := s.glyphs[localFont{size, bitmap}]; ok {
				if value := table.line(img, bounds, size); value != "" {
					return value
				}
			} else {
				candidates = append(candidates, size)
			}
		}
	}
	for _, size := range candidates {
		if ctx.Err() != nil || len(s.glyphs) >= 2 {
			break
		}
		table := s.localGlyphs(ctx, size, bitmap)
		if s.glyphs == nil {
			s.glyphs = make(map[localFont]glyphTable)
		}
		s.glyphs[localFont{size, bitmap}] = table
		if value := table.line(img, bounds, size); value != "" {
			return value
		}
	}
	return ""
}

func (table glyphTable) line(img *image.Gray, line image.Rectangle, pitch int) string {
	if len(table) == 0 {
		return ""
	}
	width := (line.Dx() + pitch - 1) / pitch * pitch
	for start := line.Min.X; start >= max(0, line.Max.X-width); start-- {
		if start+width > img.Rect.Max.X {
			continue
		}
		var text strings.Builder
		for x := start; x < start+width; x += pitch {
			r := table.match(glyphKey(img, x, x+pitch, line.Min.Y, line.Max.Y))
			if r == 0 {
				text.Reset()
				break
			}
			text.WriteRune(r)
		}
		if text.Len() > 0 {
			return text.String()
		}
	}
	return ""
}

// Small JPEG or color conversion errors are allowed only when both the
// peak and mean deviations are low. Never choose between similar candidates.
func (table glyphTable) match(key string) rune {
	if key == "" {
		return 0
	}
	if exact, ok := table[key]; ok {
		return exact
	}
	var found rune
	for pattern, r := range table {
		if len(pattern) != len(key) || pattern[0] != key[0] {
			continue
		}
		var sum int
		for i := 1; i < len(pattern); i++ {
			d := int(key[i]) - int(pattern[i])
			if d < 0 {
				d = -d
			}
			if d > 25 {
				sum = len(key) * 6
				break
			}
			sum += d
		}
		if sum > 5*len(key) {
			continue
		}
		if found != 0 || r == 0 {
			return 0
		}
		found = r
	}
	return found
}

// Trim the margins around the glyph, retaining its internal whitespace.
func glyphKey(img *image.Gray, x0, x1, y0, y1 int) string {
	left, right, top, bottom := x1, x0, y1, y0
	for y := y0; y < y1; y++ {
		for x := x0; x < x1; x++ {
			if img.Pix[y*img.Stride+x] < 220 {
				left = min(left, x)
				right = max(right, x+1)
				top = min(top, y)
				bottom = max(bottom, y+1)
			}
		}
	}
	if left >= right {
		return ""
	}
	key := make([]byte, 1, 1+(right-left)*(bottom-top))
	key[0] = byte(right - left)
	for y := top; y < bottom; y++ {
		for _, v := range img.Pix[y*img.Stride+left : y*img.Stride+right] {
			if v >= 240 {
				v = 255
			}
			key = append(key, v)
		}
	}
	return string(key)
}

func localAlphabet() string {
	// GB 2312 level-one ideographs. No vocabulary from the document is used.
	var encoded []byte
	for row := 0xb0; row <= 0xd7; row++ {
		for col := 0xa1; col <= 0xfe && len(encoded) < 2*3755; col++ {
			encoded = append(encoded, byte(row), byte(col))
		}
	}
	alphabet, err := simplifiedchinese.GBK.NewDecoder().Bytes(encoded)
	if err != nil {
		return ""
	}
	return string(alphabet)
}

func (s *localSession) localGlyphs(ctx context.Context, size int, bitmap bool) glyphTable {
	alphabet := localAlphabet()
	result, err := s.request(ctx, map[string]string{"mode": "glyphs", "bitmap": strconv.FormatBool(bitmap), "size": strconv.Itoa(size), "alphabet": alphabet}, nil)
	if err != nil {
		return nil
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(result.Glyphs))
	if err != nil || cfg.Width != size*16+30 || cfg.Height != size*2*235+30 {
		return nil
	}
	src, err := png.Decode(bytes.NewReader(result.Glyphs))
	if err != nil {
		return nil
	}
	img := image.NewGray(src.Bounds())
	draw.Draw(img, img.Rect, src, image.Point{}, draw.Src)
	table := make(glyphTable, 3755)
	for i, r := range []rune(alphabet) {
		x := 10 + (size+3)/6 + (i%16)*size
		y := 10 + (i/16)*2*size
		key := glyphKey(img, x, x+size, y, y+2*size)
		if key == "" {
			continue
		}
		if _, found := table[key]; found {
			table[key] = 0
		} else {
			table[key] = r
		}
	}
	return table
}
