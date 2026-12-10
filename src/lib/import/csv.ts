/**
 * A small RFC 4180 CSV reader. Handles quoted fields, embedded commas,
 * doubled quotes, CRLF, and a leading UTF-8 BOM — everything the real export
 * files contain. No dependency needed for this much.
 */

export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let i = 0

  const endField = () => {
    row.push(field)
    field = ''
  }
  const endRow = () => {
    endField()
    // Skip the blank row a trailing newline produces.
    if (row.length > 1 || row[0] !== '') rows.push(row)
    row = []
  }

  while (i < src.length) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === '"' && field === '') {
      quoted = true
      i++
      continue
    }
    if (c === ',') {
      endField()
      i++
      continue
    }
    if (c === '\r') {
      i++
      continue
    }
    if (c === '\n') {
      endRow()
      i++
      continue
    }
    field += c
    i++
  }
  if (field !== '' || row.length) endRow()
  return rows
}

/** Parses into objects keyed by the header row. */
export function parseCsvRows(text: string): Array<Record<string, string>> {
  const rows = parseCsv(text)
  if (!rows.length) return []
  const header = rows[0].map((h) => h.trim())
  return rows.slice(1).map((r) => {
    const o: Record<string, string> = {}
    header.forEach((h, idx) => {
      o[h] = (r[idx] ?? '').trim()
    })
    return o
  })
}

/** Serialises a row, quoting only where needed. */
export function toCsvField(v: string | number | boolean | null | undefined): string {
  if (v == null) return ''
  const s = String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/**
 * A text cell that a spreadsheet would run as a formula (=, +, -, @, or a tab
 * or carriage return first) gets a leading apostrophe, which Excel and Sheets
 * show as plain text. Numbers are left as numbers, minus signs and all.
 */
export function safeCell(v: string | number | boolean | null | undefined): string | number | boolean | null | undefined {
  return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
}

export function toCsv(header: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const lines = [header.map(toCsvField).join(',')]
  for (const r of rows) lines.push(r.map((v) => toCsvField(safeCell(v))).join(','))
  return lines.join('\n')
}
