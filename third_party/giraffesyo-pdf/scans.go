package pdf

import (
	"context"
	"errors"
	"io"

	"github.com/giraffesyo/pdf/internal/object"
)

// ScanReader is a local extension for lossless, simple scan layouts. It uses
// the same reader, operator parser and stream limits as text extraction.
// It is sequential and never interprets an image as a complete page when
// there may be text, overlays, clipping, or a nontrivial graphics state.
type ScanReader struct {
	reader *object.Reader
	pages  []object.Value
	limits Limits
}

func NewScanReader(input io.ReaderAt, size int64, limits Limits) (*ScanReader, error) {
	if err := limits.validate(); err != nil {
		return nil, err
	}
	r, err := object.NewReader(input, size)
	if err != nil {
		return nil, err
	}
	pages, err := listPages(r)
	if err != nil {
		return nil, err
	}
	return &ScanReader{r, pages, limits.normalized()}, r.Err()
}

var errRenderRequired = errors.New("pdf: page requires full rendering")

// Scan accepts only independent image placements (q cm Do Q). The caller
// must also verify that all placements lie inside the page and never overlap.
// A false result requires ordinary rendering, including on malformed inputs.
func (s *ScanReader) Scan(ctx context.Context, number int) (Page, bool) {
	if s == nil || number < 1 || number > len(s.pages) || ctx.Err() != nil {
		return Page{}, false
	}
	node := s.pages[number-1]
	page := newPage(node, number, LayoutOptions{})
	if page.Rotation != 0 || page.CropBox != page.MediaBox || !node.Key("Annots").IsNull() ||
		!node.Key("Group").IsNull() || !node.Key("UserUnit").IsNull() || !node.Key("OC").IsNull() {
		return Page{}, false
	}
	contents := node.Key("Contents")
	if contents.Kind() == object.Array && contents.Len() > s.limits.MaxImagesPerPage*4 {
		return Page{}, false
	}
	data, errs := contentBytesLimitErrorInto(nil, contents, min(s.limits.MaxStreamBytes, 64<<10))
	if len(errs) != 0 || ctx.Err() != nil {
		return Page{}, false
	}
	objects := object.Inherited(node, "Resources").Key("XObject")
	var sources []pageImage
	var ctm matrix
	step := 0
	err := interpretContentError(data, func(op []byte, args []operand) error {
		if ctx.Err() != nil || step >= s.limits.MaxOperatorsPerPage {
			return errRenderRequired
		}
		switch step % 4 {
		case 0:
			if string(op) != "q" || len(args) != 0 {
				return errRenderRequired
			}
		case 1:
			if string(op) != "cm" || !operandsAre(args, opNum, opNum, opNum, opNum, opNum, opNum) {
				return errRenderRequired
			}
			ctm = matrixFromOperands(args)
			if ctm[0] <= 0 || ctm[3] <= 0 || ctm[1] != 0 || ctm[2] != 0 {
				return errRenderRequired
			}
		case 2:
			if string(op) != "Do" || !operandsAre(args, opName) || len(sources) >= s.limits.MaxImagesPerPage {
				return errRenderRequired
			}
			obj := objects.Key(args[0].name)
			if !plainImage(obj) {
				return errRenderRequired
			}
			sources = append(sources, pageImage{ctm: ctm, xobject: obj})
		case 3:
			if string(op) != "Q" || len(args) != 0 {
				return errRenderRequired
			}
		}
		step++
		return nil
	})
	if err != nil || step%4 != 0 || len(sources) == 0 || s.reader.Err() != nil {
		return Page{}, false
	}
	loader := newImageLoader(s.limits)
	left := s.limits.MaxImagePixels
	for _, src := range sources {
		if ctx.Err() != nil {
			return Page{}, false
		}
		im, err := loader.load(src)
		if err != nil || im.Width <= 0 || im.Height <= 0 || im.Width > left/im.Height || im.ImageMask ||
			(im.Filter != "" && im.Filter != "DCTDecode") || (im.ColorSpace != "DeviceRGB" && im.ColorSpace != "DeviceGray" && im.ColorSpace != "ICCBased") {
			return Page{}, false
		}
		left -= im.Width * im.Height
		if mask := src.xobject.Key("SMask"); !mask.IsNull() && !opaqueMask(loader, mask, im) {
			return Page{}, false
		}
		page.Images = append(page.Images, im)
	}
	page.ImageCount = len(page.Images)
	return page, s.reader.Err() == nil
}

func plainImage(obj object.Value) bool {
	if obj.Kind() != object.Stream || obj.Key("Subtype").Name() != "Image" {
		return false
	}
	for _, key := range []string{"ImageMask", "Mask", "SMaskInData", "OC", "Alternates", "OPI", "Decode", "Matte", "F"} {
		if !obj.Key(key).IsNull() {
			return false
		}
	}
	return true
}

// Some exporters attach an all-white alpha channel to opaque images. Any
// actual transparency or unsupported mask goes through the full renderer.
func opaqueMask(loader *imageLoader, obj object.Value, im Image) bool {
	if !plainImage(obj) || !obj.Key("SMask").IsNull() {
		return false
	}
	m, err := loader.load(pageImage{xobject: obj})
	if err != nil || m.Filter != "" || m.ColorSpace != "DeviceGray" || m.Width != im.Width || m.Height != im.Height ||
		(m.BitsPerComponent != 8 && m.BitsPerComponent != 1) || len(m.Data) != (m.Width*m.BitsPerComponent+7)/8*m.Height {
		return false
	}
	for _, v := range m.Data {
		if v != 0xff {
			return false
		}
	}
	return true
}
