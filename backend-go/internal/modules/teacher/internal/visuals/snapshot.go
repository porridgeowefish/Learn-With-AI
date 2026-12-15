package visuals

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/xmz14/lll/backend-go/internal/modules/sources"
	"github.com/xmz14/lll/backend-go/internal/platform/filesystem"
	"github.com/xmz14/lll/backend-go/internal/platform/netproxy"
	"image"
	"image/color"
	_ "image/gif"
	"image/jpeg"
	_ "image/png"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Snapshot holds the exact raster sent to the model. A changing upstream URL
// must never substitute a different chart when the conversation is reopened.
type Snapshot struct {
	Figure Figure
	JPEG   []byte
}

var digestPattern = regexp.MustCompile("^[a-f0-9]{64}$")

func (s Snapshot) digest() string {
	f := s.Figure
	f.Asset = ""
	raw, _ := json.Marshal(f)
	h := sha256.New()
	h.Write(raw)
	h.Write(s.JPEG)
	return fmt.Sprintf("%x", h.Sum(nil))
}
func snapshotPath(id string) string {
	return filepath.Join(filesystem.WORKSPACE, "learning-visuals", id+".json")
}
func (s Snapshot) Save() error {
	if s.Figure.Asset != s.digest() {
		return errors.New("invalid snapshot")
	}
	path := snapshotPath(s.Figure.Asset)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	raw, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return filesystem.AtomicWriteFile(path, raw, 0600)
}
func LoadSnapshot(id string) (Snapshot, error) {
	var s Snapshot
	if digestPattern.MatchString(id) {
		raw, e := os.ReadFile(snapshotPath(id))
		if e == nil && json.Unmarshal(raw, &s) == nil && s.Figure.Asset == id && s.digest() == id {
			return s, nil
		}
	}
	return Snapshot{}, errors.New("unverified snapshot")
}
func Preview(ctx context.Context, f Figure) (Snapshot, error) {
	var data []byte
	var err error
	switch f.Provider {
	case "commons":
		if commonsPhoto.MatchString(f.Asset) {
			u := url.URL{Scheme: "https", Host: "upload.wikimedia.org", Path: "/wikipedia/commons/thumb/" + f.Asset + "/1280px-" + strings.Split(f.Asset, "/")[2]}
			data, _, err = fetchMedia(ctx, u.String(), maxImageBytes)
			if err != nil {
				u.Path = "/wikipedia/commons/" + f.Asset
				data, _, err = fetchMedia(ctx, u.String(), 8<<20)
			}
			break
		}
		if !validAsset(f.Provider, f.Asset) {
			return Snapshot{}, errors.New("invalid commons asset")
		}
		u := url.URL{Scheme: "https", Host: "upload.wikimedia.org", Path: "/wikipedia/commons/thumb/" + f.Asset + "/1280px-" + strings.Split(f.Asset, "/")[2] + ".png"}
		data, _, err = fetchMedia(ctx, u.String(), maxImageBytes)
	case "pubchem":
		data, _, err = Image(ctx, f.Provider, f.Asset)
	default:
		if !allowed(f.Asset, mediaHosts) || !allowed(f.SourceURL, pageHosts) {
			return Snapshot{}, errors.New("unexpected host")
		}
		u, _ := url.Parse(f.Asset)
		if strings.HasSuffix(strings.ToLower(u.Path), ".pdf") {
			page, e := strconv.Atoi(strings.TrimPrefix(u.Fragment, "page="))
			if e != nil || page <= 0 || page > 2000 {
				return Snapshot{}, errors.New("invalid page")
			}
			data, _, err = fetchMedia(ctx, f.Asset, 24<<20)
			if err == nil {
				data, err = sources.RenderReferencePage(ctx, data, page)
			}
		} else {
			data, _, err = fetchMedia(ctx, f.Asset, 8<<20)
		}
	}
	if err != nil {
		return Snapshot{}, err
	}
	return raster(f, data)
}
func raster(f Figure, data []byte) (Snapshot, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width < 96 || cfg.Height < 64 || cfg.Width > 10000 || cfg.Height > 10000 || cfg.Width*cfg.Height > 18000000 {
		return Snapshot{}, errors.New("unsupported figure dimensions")
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return Snapshot{}, err
	}
	w, h := cfg.Width, cfg.Height
	scale := max(1280, w, h)
	dst := image.NewRGBA(image.Rect(0, 0, w*1280/scale, h*1280/scale))
	for y := 0; y < dst.Bounds().Dy(); y++ {
		for x := 0; x < dst.Bounds().Dx(); x++ {
			r, g, b, a := src.At(x*scale/1280, y*scale/1280).RGBA()
			dst.SetRGBA(x, y, color.RGBA{uint8((r + 65535 - a) >> 8), uint8((g + 65535 - a) >> 8), uint8((b + 65535 - a) >> 8), 255})
		}
	}
	var buf bytes.Buffer
	if err = jpeg.Encode(&buf, dst, &jpeg.Options{Quality: 91}); err != nil {
		return Snapshot{}, err
	}
	f.Provider = "snapshot"
	f.Asset = ""
	s := Snapshot{f, buf.Bytes()}
	s.Figure.Asset = s.digest()
	return s, nil
}

var mediaClient = &http.Client{Timeout: 22 * time.Second, Transport: netproxy.Transport(), CheckRedirect: func(req *http.Request, via []*http.Request) error {
	if len(via) > 3 || !allowed(req.URL.String(), mediaHosts) {
		return errors.New("untrusted redirect")
	}
	return nil
}}

func fetchMedia(ctx context.Context, endpoint string, limit int64) ([]byte, string, error) {
	if !allowed(endpoint, mediaHosts) {
		return nil, "", errors.New("untrusted image")
	}
	data, mime, err := fetchWith(ctx, mediaClient, endpoint, limit)
	if err != nil && ctx.Err() == nil && (strings.Contains(err.Error(), "EOF") || strings.Contains(err.Error(), "INTERNAL_ERROR")) {
		return fetchWith(ctx, mediaClient, endpoint, limit)
	}
	return data, mime, err
}
