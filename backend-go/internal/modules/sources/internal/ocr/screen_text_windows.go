//go:build windows

package ocr

import (
	"context"
	"image"
	"strings"
	"unicode"
)

// ClearType screenshots often have exactly seven antialiasing levels in
// the middle (green) subpixel. Ranking those levels removes the effect of
// foreground and background colors, including light text on dark themes.
func screenLevels(pix []byte) ([256]byte, bool) {
	var levels [256]byte
	count := 0
	low, high := byte(255), byte(0)
	for i := 1; i < len(pix); i += 4 {
		v := pix[i]
		if levels[v] == 0 {
			count++
			if count > 7 {
				return levels, false
			}
			levels[v] = 1
			low, high = min(low, v), max(high, v)
		}
	}
	if count != 7 || high-low < 96 {
		return levels, false
	}
	rank := 0
	for i, v := range levels {
		if v != 0 {
			levels[i] = byte(rank * 255 / 6)
			rank++
		}
	}
	return levels, true
}

func screenMask(src *image.RGBA) *image.Gray {
	levels, ok := screenLevels(src.Pix)
	if !ok {
		return nil
	}
	mask := image.NewGray(src.Rect)
	var light, dark, red, blue int
	for i := range mask.Pix {
		p := src.Pix[4*i:][:4]
		if p[3] != 255 {
			return nil
		}
		delta := int(p[0]) - int(p[2])
		if delta > 48 {
			red++
		}
		if delta < -48 {
			blue++
		}
		mask.Pix[i] = levels[p[1]]
		switch mask.Pix[i] {
		case 0:
			dark++
		case 255:
			light++
		}
	}
	if min(red, blue) < 4 || max(light, dark) < len(mask.Pix)*2/3 {
		return nil
	}
	if dark > light {
		for i, v := range mask.Pix {
			mask.Pix[i] = 255 - v
		}
	}
	return mask
}

type screenGlyph struct {
	key    string
	letter rune
}

// Only compare characters of the same ink width and height.
type screenFont map[int][]screenGlyph

func screenBox(key string) int { return int(key[0])<<16 | len(key) }

func newScreenFont(ctx context.Context, size int) screenFont {
	alphabet := []rune(localAlphabet() + "，。？！、：；（）《》【】％＋－＝／．…～")
	for c := rune('!'); c <= '~'; c++ {
		alphabet = append(alphabet, c)
	}
	chars := make([]uint16, len(alphabet))
	for i, c := range alphabet {
		chars[i] = uint16(c)
	}
	raw, stride := screenSheet(ctx, size, chars)
	levels, ok := screenLevels(raw)
	if !ok {
		return nil
	}
	font := make(screenFont)
	step := size + 6
	cell := image.NewGray(image.Rect(0, 0, step, 2*size))
	// Browser text can start between pixel centers. Sample RGB components
	// and their midpoints to compare the actual raster at each offset.
	for index, letter := range alphabet {
		if ctx.Err() != nil {
			return nil
		}
		offset := (index/screenColumns*2*size*stride + index%screenColumns*step) * 4
		for phase := 0; phase < 6; phase++ {
			// A 32-bit GDI bitmap stores BGRX. The red component
			// following this pixel's blue component has byte offset 6.
			a, b := 2-phase/2, 2-(phase+1)/2
			if b < 0 {
				b = 6
			}
			for y := 0; y < 2*size; y++ {
				row := raw[offset+y*stride*4:]
				dst := cell.Pix[y*step:][:step]
				for x := range dst {
					dst[x] = byte((int(levels[row[4*x+a]]) + int(levels[row[4*x+b]])) / 2)
				}
			}
			key := glyphKey(cell, 0, step, 0, 2*size)
			if key != "" {
				box := screenBox(key)
				font[box] = append(font[box], screenGlyph{key, letter})
			}
		}
	}
	return font
}

// Reject any changed stroke and any ambiguous character. A difference of
// one coverage level is allowed only when most of the ink agrees.
func (font screenFont) identify(key string, wide bool) rune {
	if len(key) < 3 {
		return 0
	}
	var ink int
	for j := 1; j < len(key); j++ {
		ink += 255 - int(key[j])
	}
	var found rune
	limit := ink / 8
next:
	for _, candidate := range font[screenBox(key)] {
		var total int
		for j := 1; j < len(key); j++ {
			d := int(candidate.key[j]) - int(key[j])
			if d < 0 {
				d = -d
			}
			total += d
			if d > 43 || total > limit {
				continue next
			}
		}
		if found != 0 && found != candidate.letter {
			// Some punctuation pairs have identical ink but different
			// advances. Use the measured gap only for a true width pair.
			a, b := min(found, candidate.letter), max(found, candidate.letter)
			if b-a != 0xfee0 || a > '~' || !unicode.IsPunct(a) {
				return 0
			}
			found = a
			if wide {
				found = b
			}
			continue
		}
		found = candidate.letter
	}
	return found
}

func (font screenFont) read(img *image.Gray, line image.Rectangle, size int) string {
	if len(font) == 0 {
		return ""
	}
	var text strings.Builder
	var count, han int
	var last rune
	nextInk := func(x int) int {
		for ; x < line.Max.X; x++ {
			for y := line.Min.Y; y < line.Max.Y; y++ {
				if img.GrayAt(x, y).Y < 220 {
					return x
				}
			}
		}
		return x
	}
	for x := line.Min.X; x < line.Max.X; {
		prev := x
		x = nextInk(x)
		if x >= line.Max.X {
			break
		}
		var found rune
		width := min(size+2, line.Max.X-x)
		for ; width > 0; width-- {
			key := glyphKey(img, x, x+width, line.Min.Y, line.Max.Y)
			if key != "" && int(key[0]) == width {
				wide := nextInk(x+width)-prev >= size*3/4
				found = font.identify(key, wide)
				if found == 0 && x > prev && width < size {
					// A subpixel shift can round a faint leading column to
					// white. Only try padding inside a measured blank gap.
					padded := make([]byte, 1, 1+(len(key)-1)/width*(width+1))
					padded[0] = byte(width + 1)
					for offset := 1; offset < len(key); offset += width {
						padded = append(padded, 255)
						padded = append(padded, key[offset:offset+width]...)
					}
					found = font.identify(string(padded), wide)
				}
				if found != 0 {
					break
				}
			}
		}
		if found == 0 || x-prev > size*2 {
			return ""
		}
		if gap := x - prev; gap >= (size+2)/3 && !unicode.IsPunct(found) && !unicode.IsPunct(last) {
			text.WriteByte(' ')
		}
		text.WriteRune(found)
		last = found
		if unicode.Is(unicode.Han, found) {
			han++
		}
		count++
		x += width
	}
	if count < 4 || han < 2 {
		return ""
	}
	return text.String()
}

func (s *localSession) matchScreen(ctx context.Context, img *image.Gray, line image.Rectangle) string {
	if s.screens == nil {
		s.screens = make(map[int]screenFont)
	}
	h := line.Dy()
	var aligned, other []int
	for _, size := range []int{h + 1, h, h + 2, h - 1} {
		if size < 9 || size > 20 || line.Dx() < size*2 {
			continue
		}
		if font, ok := s.screens[size]; ok {
			if v := font.read(img, line, size); v != "" {
				return v
			}
		} else if line.Dx()%size == 0 {
			aligned = append(aligned, size)
		} else {
			other = append(other, size)
		}
	}
	// Bound font creation even for an attachment full of different sizes.
	for i, size := range append(aligned, other...) {
		if ctx.Err() != nil || len(s.screens) >= 6 || i >= 2 {
			break
		}
		font := newScreenFont(ctx, size)
		s.screens[size] = font
		if v := font.read(img, line, size); v != "" {
			return v
		}
	}
	return ""
}
