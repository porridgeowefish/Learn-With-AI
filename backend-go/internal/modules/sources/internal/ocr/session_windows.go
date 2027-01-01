//go:build windows

package ocr

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

type localSession struct {
	glyphs  map[localFont]glyphTable
	screens map[int]screenFont
	dir     string
	process *exec.Cmd
	input   io.WriteCloser
	output  *bufio.Scanner
}

func (s *localSession) start() error {
	dir, err := os.MkdirTemp("", "lll-ocr-")
	if err != nil {
		return err
	}
	s.dir = dir
	script := filepath.Join(dir, "recognize.ps1")
	// Windows PowerShell 5.1 requires a BOM for non-ASCII script text.
	if err = os.WriteFile(script, append([]byte{0xef, 0xbb, 0xbf}, windowsOCRScript...), 0600); err != nil {
		return err
	}
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if s.input, err = cmd.StdinPipe(); err != nil {
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return errors.New("windows-ocr-unavailable")
	}
	s.process = cmd
	s.output = bufio.NewScanner(stdout)
	s.output.Buffer(make([]byte, 64<<10), 8<<20)
	return nil
}

func (s *localSession) Close() {
	if s.input != nil {
		_ = s.input.Close()
	}
	if cmd := s.process; cmd != nil {
		timer := time.AfterFunc(time.Second, func() { _ = cmd.Process.Kill() })
		_ = cmd.Wait()
		timer.Stop()
	}
	if s.dir != "" {
		_ = os.RemoveAll(s.dir)
	}
	*s = localSession{}
}

// There is exactly one outstanding JSON line. Reuse the fixed path only after
// the script has closed its WinRT stream and acknowledged the preceding page.
func (s *localSession) request(ctx context.Context, request map[string]string, image []byte) (result localOCRResult, err error) {
	if err = ctx.Err(); err != nil {
		return result, err
	}
	if s.process == nil {
		if err = s.start(); err != nil {
			s.Close()
			return result, err
		}
	}
	if image != nil {
		path := filepath.Join(s.dir, "page.png")
		if err = os.WriteFile(path, image, 0600); err != nil {
			return result, err
		}
		defer os.Remove(path)
		request["path"] = path
	}
	cmd := s.process
	stop := context.AfterFunc(ctx, func() { _ = cmd.Process.Kill() })
	if err = json.NewEncoder(s.input).Encode(request); err == nil {
		if !s.output.Scan() {
			err = errors.New("windows-ocr-unavailable")
		} else if json.Unmarshal(s.output.Bytes(), &result) != nil {
			err = errors.New("windows-ocr-invalid-output")
		}
	}
	if !stop() || err != nil {
		s.Close()
		if ctx.Err() != nil {
			return localOCRResult{}, ctx.Err()
		}
		return localOCRResult{}, err
	}
	if result.Failed {
		return localOCRResult{}, errors.New("windows-ocr-unavailable")
	}
	return result, nil
}

func (s *localSession) recognize(ctx context.Context, image []byte) (PageResult, error) {
	return s.recognizeImage(ctx, image, "zh-CN", "page")
}
