package parser

import (
	"crypto/sha256"
	"fmt"
	"strings"

	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
)

type recognizedImage struct {
	digest [sha256.Size]byte
	text   string
	err    error
}

func (a *officeArchive) appendOfficeImages(part string, out *boundedText) error {
	if len(a.imageIDs[part]) == 0 {
		return nil
	}
	rels, err := a.relationships(part, "image")
	if err != nil {
		return err
	}
	return a.appendRelatedImages(part, rels, out)
}

func (a *officeArchive) readImage(name string, recognize ImageRecognizer) recognizedImage {
	if cached, ok := a.imageText[name]; ok {
		return cached
	}
	raw, err := a.loadImage(name)
	result := recognizedImage{err: err}
	if err == nil {
		digest := sha256.Sum256(raw)
		var ok bool
		result, ok = a.imageCache[digest]
		if !ok {
			result.digest = digest
			result.text, result.err = recognize(a.ctx, raw)
			a.imageCache[digest] = result
		}
	}
	a.imageText[name] = result
	return result
}

func (a *officeArchive) appendRelatedImages(part string, rels map[string]relationship, out *boundedText) error {
	// Follow only embedded references from the selected XML branch. Multiple
	// slide parts may share bytes, but each slide still needs its own caption.
	seen := make(map[[sha256.Size]byte]bool)
	for index, id := range a.imageIDs[part] {
		rel, found := rels[id]
		var result recognizedImage
		if found && strings.HasSuffix(rel.kind, "/image") {
			result = a.readImage(rel.target, out.recognize)
		} else {
			// Embedded figures require a local part. Never follow a URL or
			// silently turn a broken reference into complete coverage.
			result.err = fmt.Errorf("missing Office image relationship %q", id)
		}
		if a.ctx.Err() != nil {
			return a.ctx.Err()
		}
		if result.err != nil || strings.TrimSpace(result.text) == "" {
			if ErrorCode(result.err) == "resource_limit" {
				return result.err
			}
			if out.structure == nil {
				out.structure = &Structure{SchemaVersion: 1, ParserVersion: ParserVersion}
			}
			reason := "office-image-unread"
			if result.err == nil {
				reason = "office-image-no-text"
			}
			out.structure.Coverage.Reasons = append(out.structure.Coverage.Reasons, reason)
			continue
		}
		if !seen[result.digest] {
			seen[result.digest] = true
			start := out.b.Len()
			if err := out.text(fmt.Sprintf(i18n.Text("\nText in figure %d (OCR)\n\n%s\n", "\n图 %d 的文字（OCR）\n\n%s\n"), index+1, result.text)); err != nil {
				return err
			}
			out.ocrRanges = append(out.ocrRanges, ByteRange{Start: start, End: out.b.Len()})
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
	return readPart(a.ctx, file, int(entry.UncompressedSize64))
}
