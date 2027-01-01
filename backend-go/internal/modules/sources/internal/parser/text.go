package parser

import (
	"context"
	"encoding/csv"
	"errors"
	"io"
	"runtime"
	"strings"
	"sync"
	"unicode/utf8"
	"unsafe"

	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/encoding/unicode"
	"golang.org/x/text/encoding/unicode/utf32"
	"golang.org/x/text/transform"
)

type textFlags struct {
	invalidUTF8, nul, needsParser bool
}

const uncertainMath = "[数学结构不确定"

func needsParser(text string, table bool) bool {
	if table {
		return strings.IndexByte(text, '"') >= 0 || strings.IndexByte(text, '\\') >= 0 || strings.IndexByte(text, '|') >= 0
	}
	return strings.Contains(text, "$$") || strings.Contains(text, uncertainMath)
}

// Keep validation and marker checks on the same hot portion of the input.
// Character boundaries must be disjoint for UTF-8. For syntax only, look
// ahead far enough to catch a marker split between two workers.
func inspectText(text string, table bool) textFlags {
	parts := max(1, min(12, runtime.GOMAXPROCS(0), len(text)/(160<<10)))
	var flags [12]textFlags
	var group sync.WaitGroup
	start := 0
	for i := range parts {
		end := len(text) * (i + 1) / parts
		for skip := 0; skip < utf8.UTFMax-1 && end < len(text) && !utf8.RuneStart(text[end]); skip++ {
			end++
		}
		piece := text[start:end]
		window := text[start:min(len(text), end+len(uncertainMath)-1)]
		scan := func() {
			flags[i] = textFlags{
				invalidUTF8: !utf8.ValidString(piece),
				nul:         strings.IndexByte(piece, 0) >= 0,
				needsParser: needsParser(window, table),
			}
		}
		if i+1 == parts {
			scan()
		} else {
			group.Go(scan)
		}
		start = end
	}
	group.Wait()
	var result textFlags
	for _, f := range flags[:parts] {
		result.invalidUTF8 = result.invalidUTF8 || f.invalidUTF8
		result.nul = result.nul || f.nul
		result.needsParser = result.needsParser || f.needsParser
	}
	return result
}

// freezeText transfers a private allocation to the returned string. The only
// callers create the buffer here in the parser and finish every write first.
// Neither the input buffer nor the completed row ranges are retained or pooled.
func freezeText(data []byte) string {
	return unsafe.String(unsafe.SliceData(data), len(data))
}

// One extra byte detects a file that grew after Stat. Reject a shortened
// file as well, instead of silently producing a complete-looking prefix.
func readText(ctx context.Context, r io.Reader, size int) (string, error) {
	if size < 0 || size > MaxInputBytes {
		return "", failure("resource_limit", errors.New("text input exceeds 100 MiB"))
	}
	data := make([]byte, size+1)
	for offset := 0; offset < len(data); {
		n, err := io.ReadFull(contextReader{ctx, r}, data[offset:min(len(data), offset+(4<<20))])
		offset += n
		if err != nil {
			if err != io.EOF && err != io.ErrUnexpectedEOF {
				return "", err
			}
			if offset == size {
				return freezeText(data[:size]), nil
			}
			break
		}
	}
	return "", failure("invalid_document", errors.New("text input size changed while reading"))
}

func decodeText(ctx context.Context, r io.Reader, size int, table bool) (string, bool, error) {
	data, err := readText(ctx, r, size)
	if err != nil {
		return "", false, err
	}
	var decoder transform.Transformer
	switch {
	case strings.HasPrefix(data, "\xff\xfe\x00\x00"), strings.HasPrefix(data, "\x00\x00\xfe\xff"):
		decoder = utf32.UTF32(utf32.BigEndian, utf32.ExpectBOM).NewDecoder()
	case strings.HasPrefix(data, "\xff\xfe"), strings.HasPrefix(data, "\xfe\xff"):
		decoder = unicode.UTF16(unicode.BigEndian, unicode.ExpectBOM).NewDecoder()
	default:
		text, bom := strings.CutPrefix(data, "\xef\xbb\xbf")
		flags := inspectText(text, table)
		if !flags.invalidUTF8 && !flags.nul {
			return text, flags.needsParser, nil
		}
		if bom {
			return "", false, failure("invalid_document", errors.New("malformed UTF-8"))
		}
		if flags.nul {
			decoder = unmarkedUTF16(data)
			if decoder == nil {
				return "", false, failure("invalid_document", errors.New("text contains binary NUL bytes"))
			}
		} else {
			decoder = simplifiedchinese.GB18030.NewDecoder()
		}
	}
	var decoded strings.Builder
	_, err = io.Copy(&decoded, io.LimitReader(transform.NewReader(contextReader{ctx, strings.NewReader(data)}, decoder), 3*MaxInputBytes+1))
	if err != nil {
		return "", false, failure("invalid_document", err)
	}
	data = decoded.String()
	if strings.Contains(data, "\ufffd") || strings.IndexByte(data, 0) >= 0 {
		return "", false, failure("invalid_document", errors.New("unsupported or malformed text encoding"))
	}
	return data, needsParser(data, table), nil
}

// Require a consistent byte order and several printable ASCII code units.
// Sparse or alternating binary NULs alone are not sufficient evidence.
func unmarkedUTF16(data string) transform.Transformer {
	if len(data)%2 != 0 {
		return nil
	}
	sample := data[:min(len(data), 4096)]
	var count [2]int
	for i := 0; i < len(sample); i += 2 {
		for j := 0; j < 2; j++ {
			if sample[i+j] != 0 {
				continue
			}
			c := sample[i+1-j]
			if c != '\r' && c != '\n' && c != '\t' && (c < ' ' || c > 126) {
				return nil
			}
			count[j]++
		}
	}
	if max(count[0], count[1]) < max(4, len(sample)/8) || min(count[0], count[1]) > 0 {
		return nil
	}
	if count[0] > 0 {
		return unicode.UTF16(unicode.BigEndian, unicode.IgnoreBOM).NewDecoder()
	}
	return unicode.UTF16(unicode.LittleEndian, unicode.IgnoreBOM).NewDecoder()
}

var cellEscaper = strings.NewReplacer("\\", "\\\\", "|", "\\|", "\r\n", "<br>", "\r", "<br>", "\n", "<br>")

func escapeCell(s string) string {
	if !strings.ContainsAny(s, "\\|\r\n") {
		return s
	}
	return cellEscaper.Replace(s)
}

func tableRow(out *boundedText, cells []string) error {
	if err := out.text("| "); err != nil {
		return err
	}
	for i, cell := range cells {
		if i > 0 {
			if err := out.text(" | "); err != nil {
				return err
			}
		}
		if err := out.text(escapeCell(cell)); err != nil {
			return err
		}
	}
	return out.text(" |\n")
}

// Honor explicit Excel separator declarations and prefer CSV when several
// delimiters fit. A single ambiguous line is not enough to guess a dialect.
func csvDialect(text string, tsv bool) (string, rune) {
	if tsv {
		return text, '\t'
	}
	first, rest, ok := strings.Cut(text, "\n")
	first = strings.TrimSuffix(first, "\r")
	if ok && len(first) == 5 && strings.EqualFold(first[:4], "sep=") && strings.ContainsRune(",;\t|", rune(first[4])) {
		return rest, rune(first[4])
	}
	if !strings.ContainsAny(first, ";\t") {
		return text, ','
	}
	for _, sep := range []rune{',', ';', '\t'} {
		probe := csv.NewReader(strings.NewReader(text[:min(len(text), 64<<10)]))
		probe.Comma = sep
		probe.ReuseRecord = true
		if cells, err := probe.Read(); err != nil || len(cells) < 2 {
			continue
		}
		if _, err := probe.Read(); err == nil {
			return text, sep
		}
	}
	return text, ','
}

func extractCSV(ctx context.Context, r io.Reader, size int, tsv bool, out *boundedText) (string, error) {
	text, quoted, err := decodeText(ctx, r, size, true)
	if err != nil {
		return "", err
	}
	text, sep := csvDialect(text, tsv)
	if out.completeText && !quoted {
		return unquotedRows(ctx, text, byte(sep))
	}
	out.b.Grow(min(len(text)+len(text)/3, MaxContentBytes))
	return "", quotedRows(ctx, text, sep, out)
}

func quotedRows(ctx context.Context, text string, sep rune, out *boundedText) error {
	reader := csv.NewReader(contextReader{ctx, strings.NewReader(text)})
	reader.FieldsPerRecord = -1
	reader.ReuseRecord = true
	reader.Comma = sep
	for row := 0; ; row++ {
		cells, err := reader.Read()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return failure("invalid_document", err)
		}
		if len(cells) > 10000 {
			return tooManyColumns()
		}
		if err := tableRow(out, cells); err != nil {
			return err
		}
		if row == 0 {
			if err := tableRule(out, len(cells)); err != nil {
				return err
			}
		}
	}
}

func tooManyColumns() error {
	return failure("resource_limit", errors.New("CSV row exceeds 10000 columns"))
}
func tableRule(out *boundedText, columns int) error {
	return out.text("|" + strings.Repeat(" --- |", columns) + "\n")
}
