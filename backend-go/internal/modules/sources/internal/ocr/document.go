package ocr

import (
	"context"
	"errors"
)

// Document owns the local recognizer for one sequential parse. The zero value
// is lazy: text-only files never start a recognizer. Never share across jobs.
type Document struct{ localSession }

func (d *Document) OfficeImage(ctx context.Context, data []byte) (string, error) {
	if err := validateOfficeImage(data); err != nil {
		return "", err
	}
	result, err := d.recognizeLanguage(ctx, data, "zh-CN")
	return imageText(result, err)
}

func (d *Document) Page(ctx context.Context, provider PageProvider, image []byte) (PageResult, error) {
	if !IsLocal(provider) {
		return ExtractPage(ctx, provider, image)
	}
	if len(image) > 8<<20 {
		return PageResult{}, errors.New("image-limit")
	}
	return d.recognize(ctx, image)
}
