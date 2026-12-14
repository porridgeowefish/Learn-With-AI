package desktop

import (
	"bytes"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var downloadName = regexp.MustCompile("^download-[0-9]+$")
var releaseNumber = regexp.MustCompile("^v?[0-9]+[.][0-9]+[.][0-9]+$")
var loggedVersion = regexp.MustCompile("(?m)^Property[(]S[)]: ProductVersion = ([0-9.]+)\\r?$")

// Only inspect files written by this updater. Never recurse into cache entries.
func cleanupUpdates(root, running string, now time.Time) {
	if !releaseNumber.MatchString(running) {
		return
	}
	if _, ok := parseVersion(running); !ok {
		return
	}
	info, err := os.Lstat(root)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if !downloadName.MatchString(entry.Name()) || !entry.IsDir() || entry.Type()&os.ModeSymlink != 0 {
			continue
		}
		dir := filepath.Join(root, entry.Name())
		rootDir, err := os.OpenRoot(dir)
		if err != nil {
			continue
		}
		cleanDownload(rootDir, running, now)
		rootDir.Close()
		// Remove only an empty directory, never unrelated contents.
		if files, e := os.ReadDir(dir); e == nil && len(files) == 0 {
			_ = os.Remove(dir)
		}
	}
}

func cleanDownload(dir *os.Root, running string, now time.Time) {
	regular := func(name string) os.FileInfo {
		f, e := dir.Lstat(name)
		if e != nil || !f.Mode().IsRegular() {
			return nil
		}
		return f
	}
	// The download timeout is 30 minutes. Leave concurrent downloads alone.
	if part := regular("update.msi.partial"); part != nil {
		if now.Sub(part.ModTime()) < time.Hour {
			return
		}
		if dir.Remove("update.msi.partial") != nil {
			return
		}
	}
	if regular("update.msi") == nil {
		return
	}
	var target string
	if v := regular("version.txt"); v != nil && v.Size() < 64 {
		data, e := dir.ReadFile("version.txt")
		if e != nil {
			return
		}
		target = strings.TrimSpace(string(data))
	} else if log := regular("install.log"); log != nil && log.Size() < 16<<20 {
		// Legacy caches lack a version marker. Ignore nested uninstall properties.
		data, e := dir.ReadFile("install.log")
		if e != nil {
			return
		}
		// Windows Installer writes UTF-16LE logs. Only match ASCII property lines.
		if bytes.HasPrefix(data, []byte{0xff, 0xfe}) {
			for i := 0; i+1 < len(data); i += 2 {
				if data[i+1] == 0 {
					data[i/2] = data[i]
				} else {
					data[i/2] = 0xff
				}
			}
			data = data[:len(data)/2]
		}
		matches := loggedVersion.FindAllSubmatch(data, -1)
		if len(matches) > 0 {
			target = string(matches[len(matches)-1][1])
		}
	}
	if !releaseNumber.MatchString(target) {
		return
	}
	if _, ok := parseVersion(target); !ok || newerVersion(target, running) {
		return
	}
	if dir.Remove("update.msi") != nil {
		return
	}
	for _, name := range []string{"version.txt", "helper-ready"} {
		if regular(name) != nil {
			_ = dir.Remove(name)
		}
	}
}
