package parser

import (
	"bytes"
	"encoding/xml"
	"strings"
	"unicode/utf8"
)

// plainParagraphs recognizes consecutive unstyled, single-run paragraphs.
// Keep styled text, alternate branches, drawings and revisions in
// the regular XML parser. A failed fast read never advances the input.
func plainParagraphs(data []byte) (string, int, int) {
	const begin = "<w:p><w:r><w:t>"
	const spaced = "<w:p><w:r><w:t xml:space=\"preserve\">"
	const end = "</w:t></w:r></w:p>"
	var lines strings.Builder
	consumed, nodes := 0, 0
	for rest := data; len(rest) > 0; rest = data[consumed:] {
		prefix := len(begin)
		if !bytes.HasPrefix(rest, []byte(begin)) {
			if !bytes.HasPrefix(rest, []byte(spaced)) {
				break
			}
			prefix = len(spaced)
		}
		body := rest[prefix:]
		at := bytes.IndexByte(body, '<')
		if at < 0 || !bytes.HasPrefix(body[at:], []byte(end)) {
			break
		}
		if lines.Len() == 0 {
			lines.Grow(min(len(data), 1<<20))
		}
		lines.Write(body[:at])
		lines.WriteByte('\n')
		consumed += prefix + at + len(end)
		nodes += 3
		if nodes > 200000 {
			break
		}
	}
	if consumed == 0 {
		return "", 0, 0
	}
	// The common case needs no entity or newline conversion. Match the
	// XML character rules and defer every special sequence to encoding/xml.
	plain := lines.String()
	if literalXML(plain) {
		return plain, nodes, consumed
	}
	t, err := xml.NewDecoder(strings.NewReader(plain)).RawToken()
	text, ok := t.(xml.CharData)
	if err != nil || !ok {
		return "", 0, 0
	}
	return string(text), nodes, consumed
}

func literalXML(text string) bool {
	for _, r := range text {
		if r == '&' || r == ']' || r == utf8.RuneError || r == 0xfffe || r == 0xffff ||
			r < ' ' && r != '\n' && r != '\t' {
			return false
		}
	}
	return true
}
