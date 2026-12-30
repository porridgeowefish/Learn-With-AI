// Package i18n chooses user-facing string variants by the persisted interface
// locale. The frontend keeps the UI language in sync (POST /api/locale) and
// native surfaces plus API messages read the same persisted value.
package i18n

import "github.com/xmz14/lll/backend-go/internal/platform/config"

// Text returns the English variant when the interface locale is English,
// otherwise the Chinese variant (the product default language).
func Text(english, chinese string) string {
	if config.LocaleUI() == "en" {
		return english
	}
	return chinese
}

// NewError keeps sentinel identity stable while resolving its message at display time.
func NewError(english, chinese string) error {
	return &localizedError{english, chinese}
}

type localizedError struct{ english, chinese string }

func (e *localizedError) Error() string { return Text(e.english, e.chinese) }
