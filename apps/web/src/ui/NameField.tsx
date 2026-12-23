/** Имя игрока. Годность проверяет сервер: негодное соперник просто не увидит. */
export function NameField({ name, setName }: { name: string; setName: (name: string) => void }) {
  return (
    <input
      className="name" value={name} maxLength={20} placeholder="Твоё имя" aria-label="Твоё имя" autoComplete="nickname"
      onChange={(e) => setName(e.target.value)}
    />
  )
}
