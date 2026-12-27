//go:build !windows

package desktop

import "github.com/xmz14/lll/backend-go/internal/platform/i18n"

import "errors"

func installedUpdateSupported() bool { return false }
func readUpdateResult() string       { return "" }
func validateUpdateInstaller(string, string) error {
	return errors.New(i18n.Text("Use the Gitee installer to update on this system.", "当前系统请使用 Gitee 安装包更新"))
}
func launchUpdateInstaller(string) error {
	return errors.New(i18n.Text("Use the Gitee installer to update on this system.", "当前系统请使用 Gitee 安装包更新"))
}
