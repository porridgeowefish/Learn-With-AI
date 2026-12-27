package parser

import (
	"fmt"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"io"
	"sort"
	"strings"
)

type recognizedImage struct {
	text string
	err  error
}

func (a *officeArchive) appendOfficeImages(part string, out *boundedText) error {
	rels, err := a.relationships(part, "image")
	if err != nil {
		return err
	}
	return a.appendRelatedImages(rels, out)
}

func (a *officeArchive) appendRelatedImages(rels map[string]relationship, out *boundedText) error {
	var images []string
	seen := map[string]bool{}
	for _, relation := range rels {
		if strings.HasSuffix(relation.kind, "/image") && !seen[relation.target] {
			images = append(images, relation.target)
			seen[relation.target] = true
		}
	}
	sort.Strings(images)
	for index, name := range images {
		result, cached := a.imageText[name]
		if !cached {
			raw, err := a.loadImage(name)
			if err == nil {
				result.text, err = out.recognize(a.ctx, raw)
			}
			result.err = err
			a.imageText[name] = result
		}
		if a.ctx.Err() != nil {
			return a.ctx.Err()
		}
		if result.err != nil {
			if ErrorCode(result.err) == "resource_limit" {
				return result.err
			}
			if out.structure == nil {
				out.structure = StructureFromMarkdown(out.String(), "local")
			}
			out.structure.Coverage.Reasons = append(out.structure.Coverage.Reasons, "office-image-unread")
			continue
		}
		if strings.TrimSpace(result.text) != "" {
			start := out.b.Len()
			if err := out.text(fmt.Sprintf(i18n.Text("\nText in figure %d (OCR)\n\n%s\n", "\n图 %d 的文字（OCR）\n\n%s\n"), index+1, result.text)); err != nil {
				return err
			}
			if out.structure != nil && len(out.structure.Units) == 1 && out.structure.Units[0].Kind == "lines" {
				unit := &out.structure.Units[0]
				unit.Blocks = append(unit.Blocks, Block{ID: fmt.Sprintf("block_%d", len(unit.Blocks)+1), Type: "text", Range: ByteRange{Start: start, End: out.b.Len()}, Representation: "markdown", Provenance: "local-ocr"})
			}
		}
	}
	return nil
}

func (a *officeArchive) loadImage(name string) ([]byte, error) {
	entry := a.entries[name]
	if entry == nil {
		return nil, failure("invalid_document", fmt.Errorf("missing Office image %s", name))
	}
	if entry.UncompressedSize64 > MaxInputBytes {
		return nil, failure("resource_limit", fmt.Errorf("Office image exceeds upload size limit"))
	}
	file, err := entry.Open()
	if err != nil {
		return nil, err
	}
	defer file.Close()
	raw, err := io.ReadAll(io.LimitReader(contextReader{a.ctx, file}, MaxInputBytes+1))
	if len(raw) > MaxInputBytes {
		return nil, failure("resource_limit", fmt.Errorf("Office image exceeds upload size limit"))
	}
	return raw, err
}
