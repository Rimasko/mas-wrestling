import { Screen } from './Screen.tsx'

export function Privacy({ onBack }: { onBack: () => void }) {
  return (
    <Screen name="privacy" title="Что мы храним" onBack={onBack}>
      <dl className="help">
        <div><dt>Без входа</dt><dd>Прогресс и настройки лежат только в этом браузере.</dd></div>
        <div><dt>Аккаунт</dt><dd>Случайный номер, способ входа и твой номер у провайдера, время согласия.</dd></div>
        <div><dt>Имя</dt><dd>То, что ты сам придумал для таблицы. Его видят все.</dd></div>
        <div><dt>Игра</dt><dd>Турниры, очки, открытые бойцы.</dd></div>
        <div><dt>Cookie</dt><dd>Одна, чтобы не входить заново.</dd></div>
        <div><dt>Не храним</dt><dd>Почту, телефон, настоящее имя, фото, дату рождения. Адрес IP в базу не пишем.</dd></div>
        <div><dt>Удалить</dt><dd>Настройки → «Удалить аккаунт» стирает всё твоё на сервере.</dd></div>
      </dl>
    </Screen>
  )
}
