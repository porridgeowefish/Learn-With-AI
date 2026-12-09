package sources

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/xmz14/lll/backend-go/internal/modules/sources/internal/ocr"
	"github.com/xmz14/lll/backend-go/internal/modules/sources/internal/parser"
	"github.com/xmz14/lll/backend-go/internal/modules/sources/internal/render"
)

func SupportsChatDocument(name string) bool { return parser.Supported(name) }

// ExtractChatDocument uses the local source parser and reads a bounded sample
// of scanned PDF pages with the same renderer and local OCR as project sources.
func ExtractChatDocument(ctx context.Context, path, name string) (string, error) {
	result, err := parser.Extract(ctx, path, name)
	if !strings.EqualFold(filepath.Ext(name), ".pdf") || result.Structure == nil ||
		len(result.Structure.Coverage.UnreadUnits) == 0 {
		return result.Content, err
	}
	providerID, _ := ocr.AutomaticPageSelection()
	provider, providerErr := ocr.ResolvePageProvider(providerID, "")
	if providerErr != nil || !ocr.IsLocal(provider) {
		if err == nil {
			return result.Content + "\n\n[部分扫描页未能提取文字。]", nil
		}
		return result.Content, err
	}
	pdf, readErr := os.ReadFile(path)
	if readErr != nil {
		return "", readErr
	}
	var text strings.Builder
	text.WriteString(result.Content)
	read := 0
	for _, number := range result.Structure.Coverage.UnreadUnits[:min(4, len(result.Structure.Coverage.UnreadUnits))] {
		image, renderErr := render.Render(ctx, pdf, number)
		if renderErr != nil {
			continue
		}
		page, pageErr := ocr.ExtractPage(ctx, provider, image)
		if pageErr != nil {
			continue
		}
		read++
		if strings.TrimSpace(page.Content) != "" {
			fmt.Fprintf(&text, "\n\n## 第 %d 页（OCR）\n\n%s", number, page.Content)
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if text.Len() == 0 {
		return "", err
	}
	if read < len(result.Structure.Coverage.UnreadUnits) {
		text.WriteString("\n\n[部分扫描页未能提取文字。]")
	}
	return text.String(), nil
}
