package store

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Backup кладёт в dir копию за сегодня и оставляет keep последних. Повторный
// вызов в тот же день ничего не делает. Возвращает путь копии за сегодня.
func (s *Store) Backup(ctx context.Context, dir string, now time.Time, keep int) (string, error) {
	// VACUUM INTO принимает только строковый литерал, а Turso не понимает в нём
	// удвоенную кавычку — поэтому такой путь отклоняем, а не экранируем.
	if strings.Contains(dir, "'") {
		return "", fmt.Errorf("в пути каталога копий не должно быть кавычки: %q", dir)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, fmt.Sprintf("mas-%s.db", now.UTC().Format("20060102")))
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	// Сначала во временный файл: оборванная копия не должна выглядеть готовой.
	tmp := path + ".tmp"
	for _, f := range []string{tmp, tmp + "-wal", tmp + "-shm"} {
		os.Remove(f)
	}
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO '"+tmp+"'"); err != nil {
		return "", err
	}
	// Копия должна быть одним файлом: непустой журнал значил бы, что часть данных не в нём.
	if wal, err := os.Stat(tmp + "-wal"); err == nil && wal.Size() > 0 {
		return "", fmt.Errorf("копия неполна: остался журнал %s-wal", tmp)
	}
	os.Remove(tmp + "-wal")
	os.Remove(tmp + "-shm")
	if err := os.Rename(tmp, path); err != nil {
		return "", err
	}
	old, err := filepath.Glob(filepath.Join(dir, "mas-????????.db"))
	if err != nil {
		return "", err
	}
	slices.Sort(old)
	for i := 0; i < len(old)-keep; i++ {
		if err := os.Remove(old[i]); err != nil {
			return "", err
		}
	}
	return path, nil
}
