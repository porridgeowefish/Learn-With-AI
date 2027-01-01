//go:build windows

package ocr

import (
	"context"
	_ "embed"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

//go:embed windows_ocr.ps1
var windowsOCRScript []byte

var localProbe struct {
	sync.Mutex
	available bool
	expires   time.Time
}

func localPageProvider() (PageProvider, bool) {
	var d Document
	defer d.Close()
	return d.LocalProvider(context.Background())
}

// LocalProvider keeps the probe and the first page on the same worker.
// A canceled probe must never cache a negative result for the application.
func (d *Document) LocalProvider(parent context.Context) (PageProvider, bool) {
	// Unit tests stay isolated from the user's system OCR installation.
	if testing.Testing() && os.Getenv("LLL_TEST_WINDOWS_OCR") != "1" {
		return PageProvider{}, false
	}
	localProbe.Lock()
	defer localProbe.Unlock()
	if time.Now().After(localProbe.expires) {
		ctx, cancel := context.WithTimeout(parent, 10*time.Second)
		defer cancel()
		result, err := d.request(ctx, map[string]string{"mode": "probe"}, nil)
		if parent.Err() != nil {
			return PageProvider{}, false
		}
		localProbe.available = err == nil && result.Available
		localProbe.expires = time.Now().Add(5 * time.Second)
		if localProbe.available {
			localProbe.expires = time.Now().Add(10 * time.Minute)
		}
	}
	return PageProvider{ID: "windows-local-ocr", Kind: "windows-local", Model: "windows-zh-Hans"}, localProbe.available
}

type localOCRResult struct {
	Available bool   `json:"available"`
	Text      string `json:"text"`
	Failed    bool   `json:"failed"`
	Glyphs    []byte `json:"glyphs,omitempty"`
}

func extractLocalPage(ctx context.Context, image []byte) (PageResult, error) {
	var session localSession
	defer session.Close()
	return session.recognize(ctx, image)
}

func extractChatImage(ctx context.Context, image []byte, language string) (PageResult, error) {
	var session localSession
	defer session.Close()
	return session.recognizeLanguage(ctx, image, language)
}

func (s *localSession) recognizeLanguage(ctx context.Context, image []byte, language string) (PageResult, error) {
	return s.recognizeImage(ctx, image, language, "recognize")
}

func (s *localSession) recognizeImage(ctx context.Context, image []byte, language, mode string) (PageResult, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return PageResult{}, err
	}
	var text string
	if language != "en-US" {
		text = s.readSmallText(ctx, image)
	}
	if err := ctx.Err(); err != nil {
		return PageResult{}, err
	}
	if text == "" {
		result, err := s.request(ctx, map[string]string{"mode": mode, "language": language}, image)
		if err != nil {
			return PageResult{}, err
		}
		text = result.Text
	}
	if strings.TrimSpace(text) == "" {
		return PageResult{}, errors.New("windows-ocr-no-text")
	}
	return PageResult{Content: normalizeLocalText(text), Known: true, Tokens: map[string]int{"inputTokens": 0, "outputTokens": 0}}, nil
}
