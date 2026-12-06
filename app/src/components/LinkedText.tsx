/** Text mit anklickbaren Webadressen (z. B. die Fundstelle einer Herstelleraussage). */
export function LinkedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s„“"<>]+)/g)
  return (
    <>
      {parts.map((part, i) => {
        if (!/^https?:\/\//.test(part)) return part
        const url = part.replace(/[.,;:)]+$/, '')
        const rest = part.slice(url.length)
        return (
          <span key={i}>
            <a href={url} target="_blank" rel="noreferrer" className="site-link">
              {url.replace(/^https?:\/\/(www\.)?/, '')}
            </a>
            {rest}
          </span>
        )
      })}
    </>
  )
}
