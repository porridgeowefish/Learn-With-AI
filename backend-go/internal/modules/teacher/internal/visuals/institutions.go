package visuals

import (
	"context"
	"errors"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"golang.org/x/net/html"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

const pageHosts = "charts.ecmwf.int www.nmc.cn www.star.nesdis.noaa.gov www.noaa.gov www.weather.gov images.nasa.gov science.nasa.gov earthobservatory.nasa.gov www.nasa.gov www.usgs.gov eros.usgs.gov cdn.skfmediahub.skf.com guides.loc.gov www.esa.int esawebb.org esahubble.org www.ebi.ac.uk www.ti.com www.analog.com www.st.com www.festo.com www.smcworld.com www.skf.com www.thorlabs.com ocw.mit.edu www.physicsclassroom.com physics.bu.edu sciencedemonstrations.fas.harvard.edu home.cern www.loc.gov www.archives.gov"
const mediaHosts = pageHosts + " image.nmc.cn cdn.star.nesdis.noaa.gov images-assets.nasa.gov assets.science.nasa.gov eoimages.gsfc.nasa.gov d9-wret.s3.us-west-2.amazonaws.com media.esa.int www.esa.int cdn.esawebb.org cdn.spacetelescope.org ftp.ebi.ac.uk e2e.ti.com assets.analog.com www.st.com dam.festo.com tile.loc.gov upload.wikimedia.org printsandphotographs.loc.gov"

func allowed(raw, hosts string) bool {
	u, e := url.Parse(raw)
	if e != nil || u.Scheme != "https" || u.User != nil || u.Host == "" || len(raw) > 1800 {
		return false
	}
	for _, host := range strings.Fields(hosts) {
		if u.Host == host {
			return true
		}
	}
	return false
}

func rights() string {
	return i18n.Text("Provided by the source institution; see the original record for author and usage terms.", "来源机构提供，作者及使用条件见原始记录")
}

func candidate(page, asset, title string) Figure {
	u, _ := url.Parse(page)
	return Figure{Provider: "institution", SourceURL: page, Asset: asset, Title: plain(title, 420), Author: u.Host, License: rights()}
}
func Institutional(ctx context.Context, kind, q string) ([]Figure, error) {
	switch kind {
	case "ecmwf":
		endpoint := "https://charts.ecmwf.int/opencharts-api/v1/products/medium-z500-t850/?projection=opencharts_eastern_asia"
		var chart struct {
			Data struct {
				Attributes struct{ Title, Description, Name string }
				Link       struct{ Href string }
			}
			Meta struct{ Copyright, Licence string }
		}
		if e := getJSON(ctx, endpoint, &chart); e != nil {
			return nil, e
		}
		if chart.Data.Attributes.Name != "medium-z500-t850" || chart.Data.Attributes.Description == "" {
			return nil, errors.New("unexpected product")
		}
		f := candidate(endpoint, chart.Data.Link.Href, chart.Data.Attributes.Title+" · "+chart.Data.Attributes.Description)
		if chart.Meta.Copyright != "" {
			f.Author = plain(chart.Meta.Copyright, 240)
		}
		if chart.Meta.Licence != "" {
			f.License = plain(chart.Meta.Licence, 150)
		}
		return []Figure{f}, nil
	case "noaa":
		page := "https://www.star.nesdis.noaa.gov/GOES/fulldisk.php?sat=G19"
		body, _, err := fetch(ctx, page, 1<<20)
		if err != nil {
			return nil, err
		}
		link := noaaImage.FindString(string(body))
		if link == "" {
			return nil, errors.New("missing GOES product")
		}
		return []Figure{candidate(page, link, i18n.Text("NOAA GOES-19 GeoColor full-disk satellite image ", "NOAA GOES-19 · GeoColor 全圆盘卫星图 ")+strings.Split(link, "GEOCOLOR/")[1])}, nil
	case "cma":
		page := "https://www.nmc.cn/publish/nwpc/grapes_gfs/nh/500hPa-hgt.htm"
		body, _, e := fetch(ctx, page, 3<<20)
		if e != nil {
			return nil, e
		}
		link := cmaPNG.Find(body)
		if link == nil {
			return nil, errors.New("missing CMA product")
		}
		return []Figure{candidate(page, string(link), i18n.Text("CMA global weather pattern, Northern Hemisphere 500 hPa height forecast; time per figure", "中央气象台 CMA 全球天气模式 · 北半球 500 hPa 高度预报，时次见图"))}, nil
	case "nasa":
		var res struct {
			Collection struct {
				Items []struct {
					Data []struct {
						Title string
						ID    string `json:"nasa_id"`
						Date  string `json:"date_created"`
					}
					Links []struct{ Href string }
				}
			}
		}
		if e := getJSON(ctx, "https://images-api.nasa.gov/search?media_type=image&page_size=10&q="+url.QueryEscape(q), &res); e != nil {
			return nil, e
		}
		var out []Figure
		for _, item := range res.Collection.Items {
			if len(item.Data) == 0 {
				continue
			}
			d := item.Data[0]
			for _, l := range item.Links {
				if strings.HasSuffix(l.Href, ".jpg") && allowed(l.Href, mediaHosts) {
					out = append(out, candidate("https://images.nasa.gov/details/"+url.PathEscape(d.ID), l.Href, d.Title+" · "+d.Date))
					break
				}
			}
			if len(out) == 3 {
				break
			}
		}
		return out, nil
	case "photo":
		return searchPhotos(ctx, q)
	case "bioimage":
		return bioImages(ctx, q)
	case "institution":
		return pageImages(ctx, q)
	}
	return nil, errors.New("unsupported collection")
}

var noaaImage = regexp.MustCompile(`https://cdn\.star\.nesdis\.noaa\.gov/GOES19/ABI/FD/GEOCOLOR/[0-9]+_GOES19-ABI-FD-GEOCOLOR-1808x1808.jpg`)
var cmaPNG = regexp.MustCompile(`https://image\.nmc\.cn/product/[0-9/]+NWPR/medium/[A-Za-z0-9_]+_L50_[A-Za-z0-9_]+\.png`)
var accession = regexp.MustCompile("^S-BIAD[0-9]+$")

func bioImages(ctx context.Context, q string) ([]Figure, error) {
	const api = "https://www.ebi.ac.uk/biostudies/api/v1/"
	var result struct {
		Hits []struct {
			Accession, Title string
			IsPublic         bool
		}
	}
	if e := getJSON(ctx, api+"search?collection=bioimages&pageSize=3&query="+url.QueryEscape(q), &result); e != nil {
		return nil, e
	}
	var out []Figure
	for _, hit := range result.Hits {
		if len(out) >= 3 || !hit.IsPublic || !accession.MatchString(hit.Accession) {
			continue
		}
		base := api + "studies/" + hit.Accession
		var info struct {
			HTTPLink string
			IsPublic bool
		}
		var files struct {
			Items []struct {
				Path string
				Size int64
			}
		}
		if getJSON(ctx, base+"/info", &info) != nil || !info.IsPublic || !allowed(info.HTTPLink, "ftp.ebi.ac.uk") || getJSON(ctx, base+"/files?draw=1&start=0&length=100", &files) != nil {
			continue
		}
		for _, file := range files.Items {
			if file.Size > 8<<20 || strings.Contains(file.Path, "..") || !photoExt.MatchString(file.Path) {
				continue
			}
			link, e := url.JoinPath(info.HTTPLink, "Files", file.Path)
			if e != nil {
				continue
			}
			out = append(out, candidate("https://www.ebi.ac.uk/biostudies/bioimages/studies/"+hit.Accession, link, hit.Accession+" · "+hit.Title+" · "+file.Path))
			if len(out) == 3 {
				return out, nil
			}
		}
	}
	return out, nil
}

var photoExt = regexp.MustCompile(`(?i)\.(jpg|jpeg|png|gif)$`)
var decoration = regexp.MustCompile(`(?i)(favicon|logo|badge|sprite|/icon|banner|placeholder|tracking|social-share|social-media-fallback|avatar|us_flag|flag_small)`)

func pageImages(ctx context.Context, page string) ([]Figure, error) {
	if !allowed(page, pageHosts) {
		return nil, errors.New("unsupported institution")
	}
	u, _ := url.Parse(page)
	if strings.HasSuffix(strings.ToLower(u.Path), ".pdf") {
		num, err := strconv.Atoi(strings.TrimPrefix(u.Fragment, "page="))
		if err != nil || num < 1 || num > 2000 {
			return nil, errors.New("specify PDF #page=N")
		}
		return []Figure{candidate(page, page, u.Path+" · Page "+strconv.Itoa(num))}, nil
	}
	if photoExt.MatchString(u.Path) {
		return []Figure{candidate(page, page, u.Path)}, nil
	}
	body, mime, e := fetch(ctx, page, 4<<20)
	if e != nil {
		return nil, e
	}
	if !strings.HasPrefix(mime, "text/html") {
		return nil, errors.New("expected HTML page")
	}
	base, _ := url.Parse(page)
	z := html.NewTokenizer(strings.NewReader(string(body)))
	seen := map[string]bool{}
	var out []Figure
	title := ""
	for len(out) < 3 {
		typ := z.Next()
		if typ == html.ErrorToken {
			break
		}
		if typ != html.StartTagToken && typ != html.SelfClosingTagToken {
			continue
		}
		tag := z.Token()
		if tag.Data == "title" && z.Next() == html.TextToken {
			title = plain(string(z.Text()), 180)
			continue
		}
		if tag.Data != "img" && tag.Data != "meta" {
			continue
		}
		attrs := map[string]string{}
		for _, a := range tag.Attr {
			attrs[a.Key] = a.Val
		}
		src := attrs["data-src"]
		if src == "" {
			src = attrs["src"]
		}
		if tag.Data == "meta" {
			if attrs["property"] != "og:image" {
				continue
			}
			src = attrs["content"]
		}
		if src == "" || decoration.MatchString(src) {
			continue
		}
		u, err := base.Parse(src)
		if err != nil || !allowed(u.String(), mediaHosts) || seen[u.String()] || strings.HasSuffix(u.Path, ".svg") {
			continue
		}
		seen[u.String()] = true
		label := strings.TrimSpace(title + " " + attrs["alt"])
		if label == "" {
			label = u.Path
		}
		out = append(out, candidate(page, u.String(), label))
	}
	return out, nil
}
