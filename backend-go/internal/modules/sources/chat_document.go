package sources

import (
	"context"
	"fmt"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/xmz14/lll/backend-go/internal/modules/sources/internal/ocr"
	"github.com/xmz14/lll/backend-go/internal/modules/sources/internal/parser"
	"github.com/xmz14/lll/backend-go/internal/modules/sources/internal/render"
)

func SupportsChatDocument(name string) bool { return parser.Supported(name) }

type ChatDocument struct {
	Content string
	Units   int
	Unread  []int
	Partial bool
}

func ChatDocumentErrorCode(err error) string { return parser.ErrorCode(err) }

// ParseChatDocument keeps parsed text from every section and looks at all PDF
// pages that are missing text, adding OCR results in their original order.
func ParseChatDocument(ctx context.Context, path, name string) (ChatDocument, error) {
	result, err := parser.ExtractOfficeWithOCR(ctx, path, name, ocr.ExtractOfficeImage)
	document := ChatDocument{Content: result.Content, Partial: result.Truncated}
	if result.Structure == nil {
		return document, err
	}
	for _, reason := range result.Structure.Coverage.Reasons {
		if reason != "glyph-geometry-limit" && reason != "structure-block-limit" {
			document.Partial = true
		}
	}
	document.Unread = result.Structure.Coverage.UnreadUnits
	if len(result.Structure.Units) != 0 && (result.Structure.Units[0].Kind == "page" || result.Structure.Units[0].Kind == "slide") {
		document.Units = len(result.Structure.Units)
		for _, unit := range result.Structure.Units {
			document.Units = max(document.Units, unit.Number)
		}
		for _, n := range document.Unread {
			document.Units = max(document.Units, n)
		}
	}
	if !strings.EqualFold(filepath.Ext(name), ".pdf") || (len(document.Unread) == 0 && len(result.OCRPages) == 0) {
		return document, err
	}
	if err != nil && parser.ErrorCode(err) != "no_extractable_text" {
		return document, err
	}
	pages := make(map[int]bool, len(document.Unread)+len(result.OCRPages))
	for _, number := range document.Unread {
		pages[number] = true
	}
	for _, number := range result.OCRPages {
		pages[number] = true
	}
	document.Unread = nil
	for number := range pages {
		document.Unread = append(document.Unread, number)
	}
	sort.Ints(document.Unread)
	document.Partial = true
	providerID, _ := ocr.AutomaticPageSelection()
	provider, providerErr := ocr.ResolvePageProvider(providerID, "")
	if providerErr != nil || !ocr.IsLocal(provider) {
		return document, err
	}
	pdf, readErr := os.ReadFile(path)
	if readErr != nil {
		return document, readErr
	}
	sections := make(map[int]string, document.Units)
	for _, unit := range result.Structure.Units {
		if len(unit.Blocks) == 0 {
			continue
		}
		start, end := unit.Blocks[0].Range.Start, unit.Blocks[len(unit.Blocks)-1].Range.End
		if start >= 0 && end > start && end <= len(result.Content) {
			sections[unit.Number] = strings.TrimSpace(result.Content[start:end])
		}
	}
	renderErr := render.EachPage(ctx, pdf, document.Unread, func(number int, image []byte, imageErr error) error {
		if imageErr != nil {
			return nil
		}
		page, pageErr := ocr.ExtractPage(ctx, provider, image)
		if pageErr == nil && strings.TrimSpace(page.Content) != "" {
			if sections[number] == "" {
				sections[number] = fmt.Sprintf(i18n.Text("## Page %d (OCR)\n\n%s", "## 第 %d 页（OCR）\n\n%s"), number, page.Content)
			} else {
				sections[number] += i18n.Text("\n\nImage page recognition supplement (OCR)\n\n", "\n\n图像页面识别补充（OCR）\n\n") + page.Content
			}
			delete(pages, number)
		} else if pageErr == nil && sections[number] != "" {
			delete(pages, number)
		}
		return ctx.Err()
	})
	if ctx.Err() != nil {
		return document, ctx.Err()
	}
	if renderErr != nil || len(sections) == 0 {
		return document, err
	}

	var content strings.Builder
	for page := 1; page <= document.Units; page++ {
		if section := sections[page]; section != "" {
			content.WriteString(section)
			content.WriteString("\n\n")
		}
	}
	document.Content = content.String()
	document.Unread = nil
	for page := range pages {
		document.Unread = append(document.Unread, page)
	}
	sort.Ints(document.Unread)
	document.Partial = len(document.Unread) > 0 || result.Truncated
	return document, nil
}
