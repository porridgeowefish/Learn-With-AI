package ocr

import (
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"strings"
)

// ExtractChatImage never resolves a cloud binding and never creates a Source.
func ExtractChatImage(ctx context.Context, image []byte, language string) (string, error) {
	return imageText(extractChatImage(ctx, image, language))
}

func imageText(result PageResult, err error) (string, error) {
	if err != nil && (strings.Contains(err.Error(), "ocr-no-text")) {
		return "", nil
	}
	return result.Content, err
}

// ExtractOfficeImage applies the same decoder bounds used by chat pictures.
func ExtractOfficeImage(ctx context.Context, data []byte) (string, error) {
	var doc Document
	defer doc.Close()
	return doc.OfficeImage(ctx, data)
}

func validateOfficeImage(data []byte) error {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || int64(cfg.Width)*int64(cfg.Height) > 16_000_000 {
		return errors.New("office image format or dimensions are not supported by local OCR")
	}
	return nil
}
