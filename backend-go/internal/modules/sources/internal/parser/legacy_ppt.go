package parser

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

var olePresentationSignature = []byte{0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1}

// The disposable profile prevents the conversion from participating in the
// interactive LibreOffice session or executing document macros.
const legacyPPTProfile = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Load"><prop oor:name="UpdateLink" oor:op="fuse"><value>0</value></prop></item>
</oor:items>`

func libreOfficeBinary() (string, error) {
	names := []string{"soffice", "libreoffice"}
	switch runtime.GOOS {
	case "windows":
		names = []string{"soffice.com", "soffice.exe"}
		for _, root := range []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)")} {
			if root != "" {
				names = append(names, filepath.Join(root, "LibreOffice", "program", "soffice.com"))
			}
		}
	case "darwin":
		names = append(names, "/Applications/LibreOffice.app/Contents/MacOS/soffice")
	}
	for _, candidate := range names {
		if file, err := exec.LookPath(candidate); err == nil && filepath.IsAbs(file) {
			return file, nil
		}
	}
	return "", failure("ppt_converter_unavailable", errors.New("LibreOffice Impress is required for binary PPT files"))
}

func extractLegacyPPT(ctx context.Context, input *os.File, out *boundedText) error {
	signature := make([]byte, len(olePresentationSignature))
	if _, err := input.ReadAt(signature, 0); err != nil || !bytes.Equal(signature, olePresentationSignature) {
		return failure("invalid_document", errors.New("PPT does not have a binary PowerPoint container"))
	}
	binary, err := libreOfficeBinary()
	if err != nil {
		return err
	}
	dir, err := os.MkdirTemp("", "lwa-ppt-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	profile := filepath.Join(dir, "profile")
	if err := os.MkdirAll(filepath.Join(profile, "user"), 0700); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(profile, "user", "registrymodifications.xcu"), []byte(legacyPPTProfile), 0600); err != nil {
		return err
	}
	// Use a fixed basename and an absolute path. No uploaded filename or
	// document-derived argument reaches the executable.
	original := filepath.Join(dir, "presentation.ppt")
	f, err := os.OpenFile(original, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(f, contextReader{ctx, input})
	if closeErr := f.Close(); copyErr != nil || closeErr != nil {
		return errors.Join(copyErr, closeErr)
	}
	profilePath := filepath.ToSlash(profile)
	if !strings.HasPrefix(profilePath, "/") {
		profilePath = "/" + profilePath
	}
	profileURL := url.URL{Scheme: "file", Path: profilePath}
	convertCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	cmd := exec.CommandContext(convertCtx, binary, "-env:UserInstallation="+profileURL.String(),
		"--headless", "--norestore", "--nodefault", "--infilter=MS PowerPoint 97",
		"--convert-to", "pptx:Impress MS PowerPoint 2007 XML", "--outdir", dir, original)
	cmd.Dir = dir
	prepareOfficeCommand(cmd)
	if err := cmd.Run(); err != nil {
		if convertCtx.Err() != nil {
			return convertCtx.Err()
		}
		return failure("ppt_conversion_failed", err)
	}
	converted, err := os.Open(filepath.Join(dir, "presentation.pptx"))
	if err != nil {
		return failure("ppt_conversion_failed", err)
	}
	defer converted.Close()
	info, err := converted.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return failure("ppt_conversion_failed", errors.New("invalid converted presentation"))
	}
	return extractOffice(ctx, converted, info.Size(), ".pptx", out)
}
