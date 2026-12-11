# Football Intelligence

Мобильная панель live-матчей и статистики с двумя источниками данных: Soccer Data API (основной) и API-Football (резервный).

## Что работает
- Список матчей в прямом эфире и матчи за выбранную дату.
- Автоматический переход на API-Football, если Soccer Data не вернул матчи или недоступен.
- Live-счёт, минута, статус и базовая статистика по матчу.
- Статистика показывается только если её передал провайдер; отсутствие xG не заменяется выдуманными значениями.
- Автообновление каждые 30 секунд.
- Серверный proxy: ключи API остаются в Vercel Environment Variables и не попадают в браузер или Git.

## Источники и переменные Vercel
Добавьте в Vercel → Project → Settings → Environment Variables:
- `SOCCER_DATA_KEY` — основной Soccer Data API.
- `API_FOOTBALL_KEY` — резервный API-Football (нужен для включения второго источника).

Добавьте ключи в Production и Preview, затем выполните redeploy. Можно настроить только `API_FOOTBALL_KEY`, но для двух источников рекомендуется оставить оба.

## Покрытие
API-Football публикует покрытие Australian Championship, Victoria NPL и ряда других австралийских лиг. Наличие турнира в списке покрытия не гарантирует live-счёт, составы, статистику или xG для каждого конкретного матча: проверяйте coverage турнира/сезона в кабинете провайдера. У API-Football в обычной статистике матча доступны владение, удары, угловые, фолы, карточки, сейвы и передачи; xG для каждого матча не гарантируется.

## Локальная проверка
Требуется Node.js 18+. Установите Vercel CLI и запустите `vercel dev`. Перед запуском задайте ключи в локальном окружении. Не добавляйте ключи в файлы репозитория.

## API
- `GET /api/matches?status=live`
- `GET /api/matches?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD`
- `GET /api/matches?match_id=match_…&view=live-stats`
- `GET /api/matches?match_id=af_<fixture_id>&view=live-stats`

Провайдеры: [Soccer Data API](https://soccer-data.co/docs/reference) и [API-Football](https://www.api-football.com/documentation-v3). Частота и полнота данных зависят от турнира, сезона и тарифа источника. Приложение не генерирует фиктивные статистические значения.
