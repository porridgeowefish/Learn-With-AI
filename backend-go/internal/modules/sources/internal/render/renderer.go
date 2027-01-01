// Package render uses memory-only PDF rendering. No host directory,
// document JavaScript, forms, URLs or external programs are exposed.
package render

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/png"
	"io"
	"runtime"
	"sync"
	"time"

	pdf "github.com/giraffesyo/pdf"
	pdfium "github.com/klippa-app/go-pdfium"
	"github.com/klippa-app/go-pdfium/references"
	"github.com/klippa-app/go-pdfium/requests"
	"github.com/klippa-app/go-pdfium/webassembly"
	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/tetratelabs/wazero/experimental"
)

var gate = make(chan struct{}, 1)
var poolOnce sync.Once
var pool pdfium.Pool
var poolErr error

// OCRBatch owns one sequential render job. Use Close on completion or
// cancellation. Scans are optional and never used for previews or cloud calls.
type OCRBatch struct {
	source    []byte
	allowScan bool
	checked   bool
	scans     *pdf.ScanReader
	input     scanInput
	instance  pdfium.Pdfium
	document  references.FPDF_DOCUMENT
}

// NewOCRBatch keeps PDFium rendering on Linux because Tesseract layout analysis
// can drop lines or degrade CJK recognition on unscaled native scans. Linux
// still reuses one PDFium document across 8-page batches.
func NewOCRBatch(document []byte) *OCRBatch {
	return &OCRBatch{source: document, allowScan: runtime.GOOS != "linux"}
}

func Render(ctx context.Context, document []byte, page int) ([]byte, error) {
	b := &OCRBatch{source: document}
	defer b.Close()
	return b.Page(ctx, page)
}

func EachPage(ctx context.Context, document []byte, pages []int, visit func(int, []byte, error) error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if len(document) > 100<<20 {
		return errors.New("render-input-limit")
	}
	b := NewOCRBatch(document)
	defer b.Close()
	for i, page := range pages {
		if err := ctx.Err(); err != nil {
			return err
		}
		data, err := b.Page(ctx, page)
		// Yield the single WASM worker between batches of local OCR pages.
		if (i+1)%8 == 0 {
			b.Close()
		}
		if err := visit(page, data, err); err != nil {
			return err
		}
	}
	return ctx.Err()
}

func (b *OCRBatch) Close() {
	if b.instance != nil {
		if b.document != "" {
			_, _ = b.instance.FPDF_CloseDocument(&requests.FPDF_CloseDocument{Document: b.document})
		}
		_ = b.instance.Close()
		b.release()
	}
}
func (b *OCRBatch) release() {
	b.instance = nil
	b.document = ""
	<-gate
}

func (b *OCRBatch) borrow(ctx context.Context) error {
	select {
	case gate <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	poolOnce.Do(func() {
		pool, poolErr = webassembly.Init(webassembly.Config{
			Context: context.Background(), MaxTotal: 1, MaxIdle: 0, MinIdle: 0, ReuseWorkers: false,
			FSConfig: wazero.NewFSConfig(), Stdout: io.Discard, Stderr: io.Discard,
			RuntimeConfig: wazero.NewRuntimeConfig().WithMemoryLimitPages(4096).WithCloseOnContextDone(true).WithCoreFeatures(api.CoreFeaturesV2 | experimental.CoreFeaturesExceptionHandling),
		})
	})
	if poolErr != nil {
		<-gate
		return errors.New("renderer-unavailable")
	}
	if ctx.Err() != nil {
		<-gate
		return ctx.Err()
	}
	instance, err := pool.GetInstanceWithContext(ctx)
	if err != nil {
		<-gate
		return err
	}
	b.instance = instance
	return nil
}

// Page limits rendering independently from OCR and from the entire job.
func (b *OCRBatch) Page(parent context.Context, page int) (data []byte, err error) {
	ctx, cancel := context.WithTimeout(parent, 15*time.Second)
	defer cancel()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if len(b.source) > 100<<20 || page < 1 {
		return nil, errors.New("render-input-limit")
	}
	if b.allowScan && (!b.checked || b.scans != nil) {
		if native := b.scan(ctx, page); native != nil {
			return encodePage(ctx, native)
		}
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
	}
	if b.instance == nil {
		if err = b.borrow(ctx); err != nil {
			return nil, err
		}
	}
	instance := b.instance
	killed := make(chan struct{})
	stop := context.AfterFunc(ctx, func() { _ = instance.Kill(); close(killed) })
	defer func() {
		if !stop() {
			<-killed
			b.release()
			data, err = nil, ctx.Err()
		}
	}()
	if b.document == "" {
		doc, err := instance.FPDF_LoadMemDocument(&requests.FPDF_LoadMemDocument{Data: &b.source})
		if err != nil {
			return nil, err
		}
		b.document = doc.Document
	}
	result, err := instance.RenderPageInPixels(&requests.RenderPageInPixels{
		Page:  requests.Page{ByIndex: &requests.PageByIndex{Document: b.document, Index: page - 1}},
		Width: 2400, Height: 2400, RenderForm: false,
	})
	if err != nil {
		return nil, err
	}
	defer result.Cleanup()
	return encodePage(ctx, result.Result.RenderedImage)
}

func encodePage(ctx context.Context, img image.Image) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	bounds := img.Bounds()
	if bounds.Empty() || bounds.Dx() > 2400 || bounds.Dy() > 2400 || bounds.Dx()*bounds.Dy() > 6000000 {
		return nil, errors.New("render-image-limit")
	}
	var buf bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := encoder.Encode(&buf, img); err != nil {
		return nil, err
	}
	if buf.Len() > 8<<20 {
		return nil, errors.New("render-image-limit")
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
