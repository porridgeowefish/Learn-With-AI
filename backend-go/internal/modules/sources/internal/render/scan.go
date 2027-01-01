package render

import (
	"bytes"
	"context"
	"image"
	"image/draw"
	"math"

	pdf "github.com/giraffesyo/pdf"
)

// The sequential reader survives between pages, but a deadline only belongs
// to the current page, including when opening the PDF and enumerating pages.
type scanInput struct {
	data *bytes.Reader
	ctx  context.Context
}

func (r *scanInput) ReadAt(p []byte, off int64) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.data.ReadAt(p, off)
}

// scan only handles opaque, axis-aligned, disjoint image placements. Never
// export a hidden or cropped pixel from a PDF. On any uncertainty render the
// full page, including its clipping paths, masks, annotations and overlays.
func (b *OCRBatch) scan(ctx context.Context, number int) (img image.Image) {
	b.input.ctx = ctx
	defer func() {
		b.input.ctx = nil
		if recover() != nil || ctx.Err() != nil {
			b.scans = nil
			img = nil
		}
	}()
	if !b.checked {
		b.checked = true
		b.input.data = bytes.NewReader(b.source)
		b.scans, _ = pdf.NewScanReader(&b.input, int64(len(b.source)), pdf.Limits{
			MaxStreamBytes: 16 << 20, MaxImageBytesPerPage: 16 << 20, MaxImagesPerPage: 16,
			MaxImagePixels: 2400 * 2400, MaxOperatorsPerPage: 64,
		})
	}
	p, ok := b.scans.Scan(ctx, number)
	if !ok || len(p.Images) == 0 || ctx.Err() != nil {
		return nil
	}
	box := p.MediaBox
	base := p.Images[0]
	bounds := base.Bounds()
	scale := float64(base.Width) / (bounds.MaxX - bounds.MinX)
	// A single pixel grid must describe every placement. Skew, a fractional
	// offset or mixed resolution needs PDFium's interpolation instead.
	pixels := func(v float64) int {
		n := v * scale
		if !(n >= 0 && n <= 2400) || math.Abs(n-math.Round(n)) > 0.01 {
			return -1
		}
		return int(math.Round(n))
	}
	w, h := pixels(box.MaxX-box.MinX), pixels(box.MaxY-box.MinY)
	if w < 1 || h < 1 {
		return nil
	}
	positions := make([]image.Rectangle, 0, len(p.Images))
	for _, im := range p.Images {
		r := im.Bounds()
		x, y := pixels(r.MinX-box.MinX), pixels(box.MaxY-r.MaxY)
		if x < 0 || y < 0 || r.MinX < box.MinX || r.MinY < box.MinY || r.MaxX > box.MaxX || r.MaxY > box.MaxY ||
			pixels(r.MaxX-r.MinX) != im.Width || pixels(r.MaxY-r.MinY) != im.Height || x+im.Width > w || y+im.Height > h {
			return nil
		}
		rect := image.Rect(x, y, x+im.Width, y+im.Height)
		for _, used := range positions {
			if used.Overlaps(rect) {
				return nil
			}
		}
		positions = append(positions, rect)
	}
	page := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(page, page.Rect, image.White, image.Point{}, draw.Src)
	for i, im := range p.Images {
		if ctx.Err() != nil {
			return nil
		}
		src, err := im.Decode()
		if err != nil || src.Bounds().Size() != positions[i].Size() {
			return nil
		}
		draw.Draw(page, positions[i], src, src.Bounds().Min, draw.Src)
	}
	return page
}
