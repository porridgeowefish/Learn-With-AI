package parser

import (
	"context"
	"io"
	"runtime"
	"strings"
	"sync"
)

type rowGroup struct {
	data   string
	length int
	header int
	err    error
}

// With no quotes or escaped punctuation, every line boundary is a record
// boundary. Size each group first, then fill disjoint ranges in input order.
func unquotedRows(ctx context.Context, text string, sep byte) (string, error) {
	n := max(1, min(12, runtime.GOMAXPROCS(0), len(text)/(160<<10)))
	step := len(text) / n
	groups := make([]rowGroup, 0, n)
	for text != "" {
		end := len(text)
		if len(groups)+1 < n && step < end {
			if pos := strings.IndexByte(text[step:], '\n'); pos >= 0 {
				end = step + pos + 1
			}
		}
		groups = append(groups, rowGroup{data: text[:end]})
		text = text[end:]
	}
	var wg sync.WaitGroup
	for i := range groups {
		g := &groups[i]
		if i+1 == len(groups) {
			g.measure(ctx, sep)
		} else {
			wg.Go(func() { g.measure(ctx, sep) })
		}
	}
	wg.Wait()
	var total int
	for i := range groups {
		g := &groups[i]
		if g.err != nil {
			return "", g.err
		}
		if total == 0 && g.header > 0 {
			g.length += 2 + len(" --- |")*g.header
		} else {
			g.header = 0
		}
		total += g.length
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	result := make([]byte, total)
	offset := 0
	for i := range groups {
		g := &groups[i]
		end := offset + g.length
		section := result[offset:offset:end]
		offset = end
		if i+1 == len(groups) {
			g.write(ctx, section, sep)
		} else {
			wg.Go(func() { g.write(ctx, section, sep) })
		}
	}
	wg.Wait()
	for _, g := range groups {
		if g.err != nil {
			return "", g.err
		}
	}
	return freezeText(result), nil
}

func (g *rowGroup) measure(ctx context.Context, sep byte) {
	delimiter := string(sep)
	for line := range strings.SplitSeq(g.data, "\n") {
		if err := ctx.Err(); err != nil {
			g.err = err
			return
		}
		line = strings.TrimSuffix(line, "\r")
		if line == "" {
			continue
		}
		fields := 1 + strings.Count(line, delimiter)
		if fields > 10000 {
			g.err = tooManyColumns()
			return
		}
		if g.header == 0 {
			g.header = fields
		}
		// "| " and " |\n" frame the row. Each separator becomes
		// " | " and a remaining carriage return becomes "<br>".
		g.length += len(line) + 5 + 2*(fields-1) + 3*strings.Count(line, "\r")
	}
}

func (g *rowGroup) write(ctx context.Context, dst []byte, sep byte) {
	for line := range strings.SplitSeq(g.data, "\n") {
		if err := ctx.Err(); err != nil {
			g.err = err
			return
		}
		line = strings.TrimSuffix(line, "\r")
		if line == "" {
			continue
		}
		if strings.IndexByte(line, '\r') >= 0 {
			line = strings.ReplaceAll(line, "\r", "<br>")
		}
		dst = append(dst, "| "...)
		for {
			i := strings.IndexByte(line, sep)
			if i < 0 {
				break
			}
			dst = append(dst, line[:i]...)
			dst = append(dst, " | "...)
			line = line[i+1:]
		}
		dst = append(dst, line...)
		dst = append(dst, " |\n"...)
		if g.header != 0 {
			dst = append(dst, '|')
			for range g.header {
				dst = append(dst, " --- |"...)
			}
			dst = append(dst, '\n')
			g.header = 0
		}
	}
	if len(dst) != g.length {
		g.err = failure("invalid_document", io.ErrShortWrite)
	}
}
