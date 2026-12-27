/** Gives each cell its column name, so that on a phone a table row can stack into a card with labels. Run on the article HTML just before it is drawn. */
export function labelTables(html: string): string {
  return html.replace(/<table\b[\s\S]*?<\/table>/gi, (table) => {
    const first = /<tr\b[\s\S]*?<\/tr>/i.exec(table)?.[0] ?? ''
    const head = [...first.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => m[1].replace(/<[^>]+>/g, '').trim().replace(/"/g, '&quot;'))
    return table.replace(/<table\b[^>]*>/i, '<table class="rtable">').replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, (row) => {
      let i = 0
      return row.replace(/<td\b([^>]*)>/gi, (_m, attrs) => `<td${attrs} data-label="${head[i++] ?? ''}">`)
    })
  })
}
