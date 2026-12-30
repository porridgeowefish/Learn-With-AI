package config

import (
	"errors"
	"os"
	"path/filepath"
	"sync"
)

// Keep native UI language separate from config.local.json. Browser startup
// must never rewrite credentials, provider settings or a malformed config.
var uiLanguage struct {
	sync.Mutex
	path, locale string
}

func localePath() string { return filepath.Join(filepath.Dir(activePath("")), "ui-locale") }

// LocaleUI reads once per workspace. Changes go through SetLocaleUI.
func LocaleUI() string {
	uiLanguage.Lock()
	defer uiLanguage.Unlock()
	path := localePath()
	if uiLanguage.path != path {
		data, _ := os.ReadFile(path)
		uiLanguage.path, uiLanguage.locale = path, "zh"
		if string(data) == "en" {
			uiLanguage.locale = "en"
		}
	}
	return uiLanguage.locale
}

func SetLocaleUI(locale string) error {
	if locale != "zh" && locale != "en" {
		return errors.New("invalid locale")
	}
	uiLanguage.Lock()
	defer uiLanguage.Unlock()
	path := localePath()
	if uiLanguage.path == path && uiLanguage.locale == locale {
		return nil
	}
	if err := atomicWrite(path, []byte(locale)); err != nil {
		return err
	}
	uiLanguage.path, uiLanguage.locale = path, locale
	return nil
}
