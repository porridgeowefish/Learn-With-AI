//go:build !windows

package ocr

import "context"

type localSession struct{}

func (*Document) LocalProvider(context.Context) (PageProvider, bool) { return localPageProvider() }

func (*localSession) Close() {}
func (*localSession) recognizeLanguage(ctx context.Context, image []byte, language string) (PageResult, error) {
	return extractChatImage(ctx, image, language)
}
func (*localSession) recognize(ctx context.Context, image []byte) (PageResult, error) {
	return extractLocalPage(ctx, image)
}
