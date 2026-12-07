import { formatDateDMY, formatDateTimeDMY } from "./utils"
import {
  PDF_BOLD_FONT,
  PDF_CROATIAN_BYTE_MAP,
  PDF_REGULAR_FONT,
  type EmbeddedPdfFontData,
} from "./pdf-font-data"
import {
  DEFAULT_REPORT_SECTIONS,
  isSectionEnabled,
  type ReportSectionKey,
} from "./report-config"

/**
 * Generates an official A4 Landscape PDF document (297mm x 210mm = 841.89pt x 595.28pt)
 * with proper print margins and embedded TrueType fonts with full Croatian diacritics support
 * (č, ć, ž, š, đ, Č, Ć, Ž, Š, Đ, €).
 */

const PAGE_W = 841.89 // A4 Landscape width in points (297 mm)
const PAGE_H = 595.28 // A4 Landscape height in points (210 mm)
const MARGIN_L = 40   // ~14.1 mm left margin
const MARGIN_R = 40   // ~14.1 mm right margin
const MARGIN_T = 36   // ~12.7 mm top margin
const MARGIN_B = 38   // ~13.4 mm bottom margin
const CONTENT_W = PAGE_W - MARGIN_L - MARGIN_R // 761.89 pt

const LATIN1_OVERRIDE_FALLBACKS: Record<string, string> = {
  "Æ": "AE",
  "æ": "ae",
  "È": "E",
  "è": "e",
  "Ð": "Đ",
  "ð": "đ",
}

function normalizePdfInputText(input: string): string {
  return String(input ?? "")
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u00A0\u202F\u2009]/g, " ")
    .replace(/\u2212/g, "–")
    .replace(/\u271D/g, "†")
}

function mapCharToPdfByte(ch: string): number | null {
  if (PDF_CROATIAN_BYTE_MAP[ch] !== undefined) {
    return PDF_CROATIAN_BYTE_MAP[ch]
  }
  const code = ch.charCodeAt(0)
  if (code >= 0x20 && code <= 0x7e) {
    return code
  }
  if (code >= 0xa0 && code <= 0xff) {
    return code
  }
  return null
}

function expandUnsupportedLatinChar(ch: string): string {
  return LATIN1_OVERRIDE_FALLBACKS[ch] || ch
}

export function encodeCroatianPdfString(input: string): string {
  if (!input) return "()"
  const str = normalizePdfInputText(input)
    .replace(/\r\n/g, " ")
    .replace(/[\r\n\t]+/g, " ")

  let out = "("
  for (let i = 0; i < str.length; i++) {
    const expanded = expandUnsupportedLatinChar(str[i])
    for (let j = 0; j < expanded.length; j++) {
      const ch = expanded[j]
      if (ch === "(" || ch === ")" || ch === "\\") {
        out += "\\" + ch
        continue
      }
      const b = mapCharToPdfByte(ch)
      if (b !== null) {
        if (b >= 0x20 && b <= 0x7e) {
          out += String.fromCharCode(b)
        } else {
          out += "\\" + b.toString(8).padStart(3, "0")
        }
      } else {
        out += "-"
      }
    }
  }
  out += ")"
  return out
}

export function measureTextWidth(text: string, fontSize: number, bold = false): number {
  if (!text) return 0
  const str = normalizePdfInputText(text)
  const widths = bold ? PDF_BOLD_FONT.widths32To255 : PDF_REGULAR_FONT.widths32To255
  const fallbackWidth = widths[13] // '-' width
  let totalThousands = 0

  for (let i = 0; i < str.length; i++) {
    const expanded = expandUnsupportedLatinChar(str[i])
    for (let j = 0; j < expanded.length; j++) {
      const b = mapCharToPdfByte(expanded[j])
      if (b !== null && b >= 32 && b <= 255) {
        totalThousands += widths[b - 32] ?? fallbackWidth
      } else {
        totalThousands += fallbackWidth
      }
    }
  }

  return (totalThousands / 1000) * fontSize
}

export function wrapText(text: string, maxWidth: number, fontSize: number, bold = false): string[] {
  const clean = normalizePdfInputText(text)
    .replace(/\r\n/g, "\n")
    .trim()
  if (!clean) return ["—"]

  const paragraphs = clean.split("\n")
  const lines: string[] = []

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean)
    if (words.length === 0) {
      lines.push("")
      continue
    }
    let currentLine = ""
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word
      if (measureTextWidth(candidate, fontSize, bold) <= maxWidth) {
        currentLine = candidate
      } else {
        if (currentLine) {
          lines.push(currentLine)
        }
        // If single word is wider than maxWidth, break it by characters
        if (measureTextWidth(word, fontSize, bold) > maxWidth) {
          let chunk = ""
          for (const ch of word) {
            if (measureTextWidth(chunk + ch, fontSize, bold) <= maxWidth) {
              chunk += ch
            } else {
              if (chunk) lines.push(chunk)
              chunk = ch
            }
          }
          currentLine = chunk
        } else {
          currentLine = word
        }
      }
    }
    if (currentLine) lines.push(currentLine)
  }

  return lines.length > 0 ? lines : ["—"]
}

function buildCroatianToUnicodeCmap(): string {
  const byteToUnicodeHex = new Map<number, string>()
  for (let code = 128; code <= 255; code++) {
    byteToUnicodeHex.set(code, code.toString(16).toUpperCase().padStart(4, "0"))
  }
  for (const [ch, code] of Object.entries(PDF_CROATIAN_BYTE_MAP)) {
    byteToUnicodeHex.set(code, ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0"))
  }

  const entries = Array.from(byteToUnicodeHex.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([code, hex]) => `<${code.toString(16).toUpperCase().padStart(2, "0")}> <${hex}>`)

  // Adobe CMap limits each beginbfchar block to 100 entries
  const chunk1 = entries.slice(0, 64)
  const chunk2 = entries.slice(64)

  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<20> <FF>",
    "endcodespacerange",
    "1 beginbfrange",
    "<20> <7E> <0020>",
    "endbfrange",
    `${chunk1.length} beginbfchar`,
    ...chunk1,
    "endbfchar",
    `${chunk2.length} beginbfchar`,
    ...chunk2,
    "endbfchar",
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n")
}

function embedTrueTypeFont(
  addObject: (body: string) => number,
  font: EmbeddedPdfFontData,
  subsetTag: string,
  encodingObjNum: number,
  toUnicodeObjNum: number
): number {
  const ttfBytes = Buffer.from(font.compressedBase64, "base64")
  const fontStreamObjNum = addObject(
    `<< /Length ${ttfBytes.length} /Length1 ${font.rawLength} /Filter /FlateDecode >>\nstream\n${ttfBytes.toString(
      "latin1"
    )}\nendstream`
  )
  const pdfFontName = `${subsetTag}+${font.psName}`
  const m = font.metrics
  const descriptorObjNum = addObject(
    `<< /Type /FontDescriptor /FontName /${pdfFontName} /Flags 32 /FontBBox [${m.xMin} ${m.yMin} ${m.xMax} ${m.yMax}] /ItalicAngle 0 /Ascent ${m.ascent} /Descent ${m.descent} /CapHeight ${m.capHeight} /StemV ${font.stemV} /FontFile2 ${fontStreamObjNum} 0 R >>`
  )
  return addObject(
    `<< /Type /Font /Subtype /TrueType /BaseFont /${pdfFontName} /FirstChar 32 /LastChar 255 /Widths [${font.widths32To255.join(
      " "
    )}] /FontDescriptor ${descriptorObjNum} 0 R /Encoding ${encodingObjNum} 0 R /ToUnicode ${toUnicodeObjNum} 0 R >>`
  )
}

export function assemblePdfDocument(pages: string[][], pageW: number, pageH: number): Buffer {
  const objects: string[] = []
  const addObject = (body: string) => {
    objects.push(body)
    return objects.length // 1-based object number
  }

  addObject(`<< /Type /Catalog /Pages 2 0 R >>`) // 1
  addObject(``) // 2 placeholder for Pages

  const encodingObjNum = addObject(
    `<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [ 198 /Cacute 200 /Ccaron 208 /Dcroat 230 /cacute 232 /ccaron 240 /dcroat ] >>`
  )
  const toUnicodeStream = buildCroatianToUnicodeCmap()
  const toUnicodeBytes = Buffer.byteLength(toUnicodeStream, "binary")
  const toUnicodeObjNum = addObject(
    `<< /Length ${toUnicodeBytes} >>\nstream\n${toUnicodeStream}\nendstream`
  )

  const regularFontObjNum = embedTrueTypeFont(
    addObject,
    PDF_REGULAR_FONT,
    "HRDAAR",
    encodingObjNum,
    toUnicodeObjNum
  )
  const boldFontObjNum = embedTrueTypeFont(
    addObject,
    PDF_BOLD_FONT,
    "HRDAAB",
    encodingObjNum,
    toUnicodeObjNum
  )

  const pageObjNums: number[] = []
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const streamContent = pages[pIdx].join("\n")
    const streamBytes = Buffer.byteLength(streamContent, "binary")
    const contentObjNum = addObject(`<< /Length ${streamBytes} >>\nstream\n${streamContent}\nendstream`)
    const pageObjNum = addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(
        2
      )}] /Resources << /Font << /F1 ${regularFontObjNum} 0 R /F2 ${boldFontObjNum} 0 R >> >> /Contents ${contentObjNum} 0 R >>`
    )
    pageObjNums.push(pageObjNum)
  }

  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${
    pages.length
  } >>`

  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"
  const offsets: number[] = []

  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, "binary"))
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`
  }

  const xrefOffset = Buffer.byteLength(pdf, "binary")
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += `0000000000 65535 f \n`
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  return Buffer.from(pdf, "binary")
}

interface RGB {
  r: number
  g: number
  b: number
}

const COLORS = {
  navy: { r: 0.106, g: 0.169, b: 0.212 },       // #1B2B36
  gold: { r: 0.808, g: 0.639, b: 0.412 },       // #CEA369
  slate900: { r: 0.059, g: 0.09, b: 0.165 },    // #0F172A
  slate700: { r: 0.2, g: 0.255, b: 0.333 },     // #334155
  slate500: { r: 0.392, g: 0.455, b: 0.545 },   // #64748B
  slate400: { r: 0.58, g: 0.639, b: 0.722 },    // #94A3B8
  slate200: { r: 0.886, g: 0.91, b: 0.941 },    // #E2E8F0
  slate100: { r: 0.945, g: 0.961, b: 0.976 },   // #F1F5F9
  slate50: { r: 0.973, g: 0.98, b: 0.988 },     // #F8FAFC
  emerald700: { r: 0.016, g: 0.471, b: 0.341 }, // #047857
  emerald50: { r: 0.925, g: 0.992, b: 0.961 },  // #ECFDF5
  amber50: { r: 1.0, g: 0.984, b: 0.922 },      // #FFFBEB
  white: { r: 1, g: 1, b: 1 },
}

interface TableColumn {
  header: string
  width: number
  align?: "left" | "right" | "center"
  bold?: boolean
  color?: RGB
}

export interface ReportPdfInput {
  startDate: string
  endDate: string
  generatedBy: string
  generatedByRole: string
  reportType?: "detailed" | "summary"
  reportData: any
  selectedSections?: ReportSectionKey[]
  narrativeText?: string
  templateLabel?: string
}

export function generateReportPdfBuffer(input: ReportPdfInput): Buffer {
  const {
    startDate,
    endDate,
    generatedBy,
    generatedByRole,
    reportType = "detailed",
    reportData,
    selectedSections = DEFAULT_REPORT_SECTIONS,
    narrativeText,
    templateLabel,
  } = input
  const isSummary = reportType === "summary"
  const s = reportData?.summary || {}
  const d = reportData?.details || {}
  const showSec = (key: ReportSectionKey) => isSectionEnabled(selectedSections, key)

  const pages: string[][] = []
  let currentCommands: string[] = []
  let cursorY = MARGIN_T // Top-down coordinate (0 = top of page, PAGE_H = bottom)

  const pdfY = (topY: number) => Number((PAGE_H - topY).toFixed(2))
  const fmtColor = (c: RGB) => `${c.r.toFixed(3)} ${c.g.toFixed(3)} ${c.b.toFixed(3)}`

  const startNewPage = (isFirstPage = false) => {
    if (!isFirstPage) {
      pages.push(currentCommands)
      currentCommands = []
    }
    cursorY = MARGIN_T

    if (!isFirstPage) {
      // Compact running header on continuation pages
      drawRect(MARGIN_L, cursorY, CONTENT_W, 18, COLORS.slate100, COLORS.slate200, 0.5)
      drawText(
        "HRVATSKO RODOSLOVNO DRUŠTVO „PAVAO RITTER VITEZOVIĆ” ZAGREB — Službeno periodičko izvješće",
        MARGIN_L + 6,
        cursorY + 12,
        7.5,
        true,
        COLORS.navy
      )
      drawText(
        `Razdoblje: ${formatDateDMY(startDate)} – ${formatDateDMY(endDate)}`,
        PAGE_W - MARGIN_R - 6,
        cursorY + 12,
        7.5,
        false,
        COLORS.slate700,
        "right"
      )
      cursorY += 26
    }
  }

  const ensureSpace = (neededHeight: number): boolean => {
    if (cursorY + neededHeight > PAGE_H - MARGIN_B) {
      startNewPage(false)
      return true
    }
    return false
  }

  const drawRect = (
    x: number,
    topY: number,
    w: number,
    h: number,
    fill?: RGB,
    stroke?: RGB,
    lineWidth = 0.6
  ) => {
    const yBottom = pdfY(topY + h)
    let cmd = "q\n"
    cmd += `${lineWidth.toFixed(2)} w\n`
    if (fill) cmd += `${fmtColor(fill)} rg\n`
    if (stroke) cmd += `${fmtColor(stroke)} RG\n`
    const op = fill && stroke ? "B" : fill ? "f" : "S"
    cmd += `${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}\n`
    cmd += "Q"
    currentCommands.push(cmd)
  }

  const drawLine = (x1: number, topY1: number, x2: number, topY2: number, stroke: RGB, lineWidth = 0.8) => {
    let cmd = "q\n"
    cmd += `${lineWidth.toFixed(2)} w\n`
    cmd += `${fmtColor(stroke)} RG\n`
    cmd += `${x1.toFixed(2)} ${pdfY(topY1).toFixed(2)} m ${x2.toFixed(2)} ${pdfY(topY2).toFixed(2)} l S\n`
    cmd += "Q"
    currentCommands.push(cmd)
  }

  const drawText = (
    text: string,
    x: number,
    baselineTopY: number,
    fontSize: number,
    bold = false,
    color: RGB = COLORS.slate900,
    align: "left" | "right" | "center" = "left"
  ) => {
    const str = String(text ?? "")
    if (!str) return
    let drawX = x
    if (align === "right") {
      drawX = x - measureTextWidth(str, fontSize, bold)
    } else if (align === "center") {
      drawX = x - measureTextWidth(str, fontSize, bold) / 2
    }

    const fontRef = bold ? "/F2" : "/F1"
    let cmd = "BT\n"
    cmd += `${fmtColor(color)} rg\n`
    cmd += `${fontRef} ${fontSize.toFixed(2)} Tf\n`
    cmd += `1 0 0 1 ${drawX.toFixed(2)} ${pdfY(baselineTopY).toFixed(2)} Tm\n`
    cmd += `${encodeCroatianPdfString(str)} Tj\n`
    cmd += "ET"
    currentCommands.push(cmd)
  }

  const drawSectionHeader = (title: string, rightSubtitle?: string) => {
    ensureSpace(34)
    cursorY += 6
    drawRect(MARGIN_L, cursorY, CONTENT_W, 18, COLORS.navy)
    drawRect(MARGIN_L, cursorY, 4, 18, COLORS.gold)
    drawText(title, MARGIN_L + 10, cursorY + 12.5, 8.5, true, COLORS.white)
    if (rightSubtitle) {
      drawText(rightSubtitle, PAGE_W - MARGIN_R - 8, cursorY + 12.5, 8, false, COLORS.gold, "right")
    }
    cursorY += 22
  }

  const drawTable = (
    columns: TableColumn[],
    rows: string[][],
    options?: {
      emptyMessage?: string
      footerRow?: { label: string; value: string }
      fontSize?: number
    }
  ) => {
    const fontSize = options?.fontSize ?? 7.5
    const lineHeight = fontSize + 3
    const padX = 5
    const padY = 4

    if (!rows || rows.length === 0) {
      ensureSpace(20)
      drawRect(MARGIN_L, cursorY, CONTENT_W, 18, COLORS.slate50, COLORS.slate200, 0.5)
      drawText(options?.emptyMessage || "Nema zabilježenih podataka u odabranom razdoblju.", MARGIN_L + 8, cursorY + 12, 8, false, COLORS.slate500)
      cursorY += 22
      return
    }

    const renderHeaderRow = () => {
      const hHeight = 17
      drawRect(MARGIN_L, cursorY, CONTENT_W, hHeight, COLORS.slate100, COLORS.slate200, 0.5)
      let colX = MARGIN_L
      for (const col of columns) {
        const textX =
          col.align === "right"
            ? colX + col.width - padX
            : col.align === "center"
            ? colX + col.width / 2
            : colX + padX
        drawText(col.header, textX, cursorY + 11.5, 7.5, true, COLORS.slate700, col.align || "left")
        colX += col.width
      }
      cursorY += hHeight
    }

    ensureSpace(36)
    renderHeaderRow()

    for (let rIdx = 0; rIdx < rows.length; rIdx++) {
      const row = rows[rIdx]
      const wrappedCells: string[][] = columns.map((col, cIdx) =>
        wrapText(row[cIdx] ?? "—", col.width - padX * 2, fontSize, col.bold)
      )
      const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length))
      const rowHeight = maxLines * lineHeight + padY * 2

      if (cursorY + rowHeight > PAGE_H - MARGIN_B) {
        startNewPage(false)
        renderHeaderRow()
      }

      const bg = rIdx % 2 === 1 ? COLORS.slate50 : COLORS.white
      drawRect(MARGIN_L, cursorY, CONTENT_W, rowHeight, bg, COLORS.slate200, 0.4)

      let colX = MARGIN_L
      for (let cIdx = 0; cIdx < columns.length; cIdx++) {
        const col = columns[cIdx]
        const lines = wrappedCells[cIdx]
        const textColor = col.color || COLORS.slate900
        const textX =
          col.align === "right"
            ? colX + col.width - padX
            : col.align === "center"
            ? colX + col.width / 2
            : colX + padX

        for (let lIdx = 0; lIdx < lines.length; lIdx++) {
          const baseline = cursorY + padY + fontSize + lIdx * lineHeight
          drawText(lines[lIdx], textX, baseline, fontSize, Boolean(col.bold), textColor, col.align || "left")
        }
        colX += col.width
      }
      cursorY += rowHeight
    }

    if (options?.footerRow) {
      const fHeight = 18
      if (cursorY + fHeight > PAGE_H - MARGIN_B) {
        startNewPage(false)
      }
      drawRect(MARGIN_L, cursorY, CONTENT_W, fHeight, COLORS.emerald50, COLORS.slate200, 0.5)
      drawText(options.footerRow.label, MARGIN_L + 8, cursorY + 12, 8, true, COLORS.navy)
      drawText(
        options.footerRow.value,
        PAGE_W - MARGIN_R - 8,
        cursorY + 12,
        8.5,
        true,
        COLORS.emerald700,
        "right"
      )
      cursorY += fHeight
    }

    cursorY += 4
  }

  // ─── START PAGE 1 ─────────────────────────────────────────────────────────
  startNewPage(true)

  // Official Memorandum Header
  drawRect(MARGIN_L, cursorY, CONTENT_W, 48, COLORS.navy)
  drawRect(MARGIN_L, cursorY + 45, CONTENT_W, 3, COLORS.gold)

  drawText(
    "HRVATSKO RODOSLOVNO DRUŠTVO „PAVAO RITTER VITEZOVIĆ” ZAGREB",
    MARGIN_L + 14,
    cursorY + 18,
    13,
    true,
    COLORS.white
  )
  drawText(
    isSummary
      ? "SLUŽBENO SUMARNO PERIODIČKO IZVJEŠĆE O RADU, FINANCIJAMA I AKTIVNOSTIMA DRUŠTVA"
      : "SLUŽBENO DETALJNO PERIODIČKO IZVJEŠĆE O RADU, FINANCIJAMA I AKTIVNOSTIMA DRUŠTVA",
    MARGIN_L + 14,
    cursorY + 31,
    8.5,
    true,
    COLORS.gold
  )
  drawText(
    `Izvještajno razdoblje: ${formatDateDMY(startDate)} — ${formatDateDMY(endDate)}${
      templateLabel ? `  •  ${templateLabel}` : ""
    }`,
    MARGIN_L + 14,
    cursorY + 41,
    8,
    false,
    COLORS.white
  )

  drawText(
    `Generirano: ${formatDateTimeDMY(reportData?.generatedAt || new Date())}`,
    PAGE_W - MARGIN_R - 12,
    cursorY + 20,
    8,
    false,
    COLORS.white,
    "right"
  )
  drawText(
    `Izradio/la: ${generatedBy} (${generatedByRole})`,
    PAGE_W - MARGIN_R - 12,
    cursorY + 33,
    8,
    true,
    COLORS.gold,
    "right"
  )

  cursorY += 56

  // ─── UVODNI SAŽETAK ZA ZAPISNIK (AKO JE UKLJUČEN) ─────────────────────────
  const cleanNarrative = String(narrativeText || "").trim()
  if (showSec("narrative") && cleanNarrative) {
    drawSectionHeader("UVODNI SAŽETAK ZA ZAPISNIK I SKUPŠTINU")
    const paras = cleanNarrative.split(/\n+/).map((p) => p.trim()).filter(Boolean)
    for (const para of paras) {
      const lines = wrapText(para, CONTENT_W - 18, 8.2, false)
      const boxH = lines.length * 11 + 8
      ensureSpace(boxH + 4)
      drawRect(MARGIN_L, cursorY, CONTENT_W, boxH, COLORS.amber50, COLORS.slate200, 0.5)
      drawRect(MARGIN_L, cursorY, 3, boxH, COLORS.gold)
      for (let li = 0; li < lines.length; li++) {
        drawText(lines[li], MARGIN_L + 9, cursorY + 12 + li * 11, 8.2, false, COLORS.slate900)
      }
      cursorY += boxH + 4
    }
  }

  // ─── I. SAŽETAK KLJUČNIH POKAZATELJA (6 Kartica u 1 redu) ─────────────────
  drawSectionHeader(
    "I. SAŽETAK KLJUČNIH POKAZATELJA I STATISTIKA",
    `Ukupni prihodi u razdoblju: ${Number(s.totalRevenue || 0).toFixed(2)} €`
  )

  const kpiGap = 6
  const kpiCount = 6
  const kpiWidth = (CONTENT_W - kpiGap * (kpiCount - 1)) / kpiCount
  const kpiHeight = 42
  const kpis = [
    {
      label: "NOVI / REAKTIVIRANI",
      value: `${s.newMembersCount ?? 0} / ${s.reactivatedMembersCount ?? 0}`,
      sub: `Baza: ${s.totalMembers ?? 0} | Akt: ${s.activeMembers ?? 0}`,
      color: COLORS.navy,
    },
    {
      label: "ČLANARINE",
      value: `${Number(s.paymentsTotalAmount || 0).toFixed(2)} €`,
      sub: `${s.paymentsCount ?? 0} upl. | Napl: ${s.collectionRatePct ?? 0}%`,
      color: COLORS.emerald700,
    },
    {
      label: "DONACIJE",
      value: `${Number(s.donationsTotalAmount || 0).toFixed(2)} €`,
      sub: `${s.donationsCount ?? 0} don. (Član: ${s.memberDonationsCount ?? 0})`,
      color: COLORS.gold,
    },
    {
      label: "UKUPNI PRIHODI",
      value: `${Number(s.totalRevenue || 0).toFixed(2)} €`,
      sub: "Članarine + donacije",
      color: COLORS.emerald700,
    },
    {
      label: "E-POŠTA / OPOMENE",
      value: `${s.receivedEmailsCount ?? 0} / ${s.sentEmailsCount ?? 0}`,
      sub: `Podsjetnici: ${s.firstPaymentRemindersSent ?? 0} (1.) + ${s.secondPaymentRemindersSent ?? 0} (2.)`,
      color: COLORS.navy,
    },
    {
      label: "DOGAĐANJA / SUDIONICI",
      value: `${(s.meetingsCount ?? 0) + (s.lecturesCount ?? 0)} (${s.eventsTotalAttendees ?? 0})`,
      sub: `${s.meetingsCount ?? 0} sjed. / ${s.lecturesCount ?? 0} pred.`,
      color: COLORS.navy,
    },
  ]

  for (let i = 0; i < kpis.length; i++) {
    const kx = MARGIN_L + i * (kpiWidth + kpiGap)
    const item = kpis[i]
    drawRect(kx, cursorY, kpiWidth, kpiHeight, COLORS.slate50, COLORS.slate200, 0.6)
    drawRect(kx, cursorY, kpiWidth, 2.5, item.color)
    drawText(item.label, kx + 6, cursorY + 12, 6.5, true, COLORS.slate500)
    drawText(item.value, kx + 6, cursorY + 25.5, 10.5, true, item.color)
    drawText(item.sub, kx + 6, cursorY + 36.5, 6.2, false, COLORS.slate500)
  }
  cursorY += kpiHeight + 8

  if (showSec("trends") && d.comparison?.metrics) {
    const cmp = d.comparison
    const cm = cmp.metrics
    const fmtDelta = (item: any, suffix = "") => {
      if (!item) return "—"
      const sign = item.delta > 0 ? "+" : ""
      return `${sign}${item.delta}${suffix} (${sign}${item.deltaPct}%)`
    }
    drawSectionHeader(
      "I-B. TRENDOVI I USPOREDBA S PRETHODNIM RAZDOBLJEM",
      `Usporedno razdoblje: ${formatDateDMY(cmp.prevStartDate)} — ${formatDateDMY(cmp.prevEndDate)}`
    )
    drawTable(
      [
        { header: "Pokazatelj", width: 250, align: "left", bold: true },
        { header: "Promatrano razdoblje", width: 170, align: "right", bold: true, color: COLORS.navy },
        { header: "Usporedno razdoblje", width: 170, align: "right", color: COLORS.slate700 },
        { header: "Promjena / Trend", width: CONTENT_W - 590, align: "right", bold: true, color: COLORS.emerald700 },
      ],
      [
        ["Uplaćene članarine (EUR)", `${Number(cm.paymentsTotalAmount?.current || 0).toFixed(2)} €`, `${Number(cm.paymentsTotalAmount?.previous || 0).toFixed(2)} €`, fmtDelta(cm.paymentsTotalAmount, " €")],
        ["Primljene donacije (EUR)", `${Number(cm.donationsTotalAmount?.current || 0).toFixed(2)} €`, `${Number(cm.donationsTotalAmount?.previous || 0).toFixed(2)} €`, fmtDelta(cm.donationsTotalAmount, " €")],
        ["Novoupisani članovi", `${cm.newMembersCount?.current ?? 0}`, `${cm.newMembersCount?.previous ?? 0}`, fmtDelta(cm.newMembersCount)],
        ["Održane sjednice i predavanja", `${(cm.meetingsCount?.current ?? 0) + (cm.lecturesCount?.current ?? 0)}`, `${(cm.meetingsCount?.previous ?? 0) + (cm.lecturesCount?.previous ?? 0)}`, `${(cm.meetingsCount?.delta ?? 0) + (cm.lecturesCount?.delta ?? 0) >= 0 ? "+" : ""}${(cm.meetingsCount?.delta ?? 0) + (cm.lecturesCount?.delta ?? 0)}`],
        ["Zaprimljeni istraživački upiti", `${cm.inquiriesReceivedCount?.current ?? 0}`, `${cm.inquiriesReceivedCount?.previous ?? 0}`, fmtDelta(cm.inquiriesReceivedCount)],
        ["Zatvoreni istraživački predmeti", `${cm.inquiriesClosedCount?.current ?? 0}`, `${cm.inquiriesClosedCount?.previous ?? 0}`, fmtDelta(cm.inquiriesClosedCount)],
      ],
      { fontSize: 7.4 }
    )
  }

  const reactivatedMembers = Array.isArray(d.reactivatedMembers) ? d.reactivatedMembers : []

  if (isSummary) {
    // ─── SUMARNI IZVJEŠTAJ: SAŽETE TABLICE ──────────────────────────────────
    if (showSec("membership")) {
      drawSectionHeader(
        "II. SAŽETAK ČLANSTVA I PONOVNIH AKTIVACIJA",
        `Ukupno evidentirano članova: ${s.totalMembers ?? 0}`
      )
      drawTable(
        [
          { header: "Kategorija članstva", width: 280, align: "left", bold: true },
          { header: "Opis pokazatelja", width: 360, align: "left", color: COLORS.slate700 },
          { header: "Broj", width: CONTENT_W - 640, align: "right", bold: true, color: COLORS.navy },
        ],
        [
          ["Aktivni članovi (podmireno / počasni / oslobođeni)", "Važeće članstvo s urednom evidencijom na dan izvješća", `${s.activeMembers ?? 0}`],
          ["Članovi s dugom članarine", "Aktivno članstvo s isteklom članarinom (unutar roka tolerancije)", `${s.overdueMembers ?? 0}`],
          ["Ispisani / neaktivni članovi (bez preminulih)", "Neaktivno članstvo zbog duljeg neplaćanja ili ispisa", `${s.inactiveExpelledMembers ?? 0}`],
          ["Preminuli / Počasni članovi", "Evidencija preminulih i počasnih članova Društva", `${s.deceasedMembers ?? 0} / ${s.honoraryMembers ?? 0}`],
          ["Novoupisani članovi u razdoblju", "Članovi s datumom učlanjenja unutar izvještajnog razdoblja", `${s.newMembersCount ?? 0}`],
          [
            "Ponovno aktivirani članovi (ukupno)",
            `Bili ispisani/neaktivni: ${s.reactivatedFromInactiveCount ?? 0}  •  Bili s dugom članarine: ${s.reactivatedFromOverdueCount ?? 0}`,
            `${s.reactivatedMembersCount ?? 0}`,
          ],
        ]
      )

      if (reactivatedMembers.length > 0 && reactivatedMembers.length <= 20) {
        drawTable(
          [
            { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
            { header: "Ponovno aktivirani član", width: 200, align: "left", bold: true },
            { header: "Prethodni status", width: 175, align: "left", color: COLORS.slate700 },
            { header: "Datum reaktivacije", width: 95, align: "left" },
            { header: "Način i iznos", width: CONTENT_W - 502, align: "right", color: COLORS.emerald700, bold: true },
          ],
          reactivatedMembers.map((r: any, idx: number) => [
            `${idx + 1}.`,
            r.name || "—",
            r.previousStatus || "Neaktivan",
            formatDateDMY(r.reactivatedAt),
            r.method === "uplata" ? `Uplata (${Number(r.paymentAmount || 0).toFixed(2)} €)` : "Ručna reaktivacija",
          ]),
          { fontSize: 7.2 }
        )
      }
    }

    if (showSec("finances") || showSec("donations")) {
      const pr = d.paymentReminders || {}
      const dc = d.donationsCampaign || {}
      drawSectionHeader(
        "III. FINANCIJSKI SAŽETAK, PODSJETNICI I KAMPANJA DONACIJA",
        `Ukupno prihodi: ${Number(s.totalRevenue || 0).toFixed(2)} €`
      )
      drawTable(
        [
          { header: "Vrsta prihoda / pokazatelj", width: 250, align: "left", bold: true },
          { header: "Broj transakcija / opis učinka", width: 380, align: "left", color: COLORS.slate700 },
          { header: "Iznos / Vrijednost", width: CONTENT_W - 630, align: "right", bold: true, color: COLORS.emerald700 },
        ],
        [
          ...(showSec("finances")
            ? [
                [
                  "Uplate članarina",
                  `${s.paymentsCount ?? 0} uplata (${s.uniquePayingMembersCount ?? 0} članova) • Stopa naplativosti: ${s.collectionRatePct ?? 0}%`,
                  `${Number(s.paymentsTotalAmount || 0).toFixed(2)} €`,
                ],
                [
                  "Podsjetnici za članarinu (1. i 2. faza)",
                  `1. opomena: ${pr.firstRemindersInPeriod ?? 0}  •  2. ljudski podsjetnik: ${pr.secondRemindersInPeriod ?? 0}  •  Naknadno uplatilo: ${pr.convertedAfterReminderCount ?? 0} (${pr.conversionRatePct ?? 0}%)`,
                  `${pr.totalRemindersInPeriod ?? s.paymentRemindersSent ?? 0}`,
                ],
              ]
            : []),
          ...(showSec("donations")
            ? [
                [
                  "Donacije članova Društva",
                  `${s.memberDonationsCount ?? 0} donacija povezanih s članovima Društva`,
                  `${Number(s.memberDonationsTotalAmount || 0).toFixed(2)} €`,
                ],
                [
                  "Donacije vanjskih osoba i tvrtki",
                  `${s.externalDonationsCount ?? 0} donacija tvrtki, obrta i građana`,
                  `${Number(s.externalDonationsTotalAmount || 0).toFixed(2)} €`,
                ],
                [
                  "Lijevak kampanje donacija i potvrde",
                  `Pozivi: ${dc.initialEmailsSentInPeriod ?? 0}  •  AI podsjetnici: ${dc.followUpEmailsSentInPeriod ?? 0}  •  Bounce: ${dc.bouncedInPeriod ?? 0}  •  Potvrde izdane: ${dc.receiptsIssuedCount ?? 0}  •  Cilj ukupno: ${dc.targetProgressPct ?? 0}%`,
                  `${dc.conversionRatePct ?? 0}% konv.`,
                ],
              ]
            : []),
        ],
        {
          footerRow: {
            label: "UKUPNO OSTVARENI PRIHODI U RAZDOBLJU (ČLANARINE + DONACIJE):",
            value: `${Number(s.totalRevenue || 0).toFixed(2)} €`,
          },
        }
      )
    }

    drawSectionHeader("IV. SAŽETAK AKTIVNOSTI DRUŠTVA, KOMUNIKACIJE I SUSTAVA")
    const summaryActRows: string[][] = []
    if (showSec("events")) {
      summaryActRows.push([
        "Sjednice, predavanja i prisutnost",
        `Sjednice: ${s.meetingsCount ?? 0} (${s.meetingsTotalAttendees ?? 0} pris.)  •  Predavanja: ${s.lecturesCount ?? 0} (${s.lecturesTotalAttendees ?? 0} pris.)`,
        `${(s.meetingsCount ?? 0) + (s.lecturesCount ?? 0)} (${s.eventsTotalAttendees ?? 0} sud.)`,
      ])
    }
    if (showSec("research")) {
      summaryActRows.push([
        "Rodoslovna istraživanja (Upiti)",
        `Zaprimljeno: ${s.inquiriesCount ?? 0}  •  Zatvoreno u razdoblju: ${s.inquiriesClosedInPeriodCount ?? 0}  •  Prosj. trajanje: ${s.avgResolutionDays !== null && s.avgResolutionDays !== undefined ? `${s.avgResolutionDays} d.` : "—"}`,
        `${s.inquiriesCount ?? 0} / ${s.inquiriesClosedInPeriodCount ?? 0}`,
      ])
      summaryActRows.push([
        "Anketa zadovoljstva korisnika (istraživanja)",
        `Poslano: ${s.feedbackSentCount ?? 0}  •  Ispunjeno: ${s.feedbackSubmittedCount ?? 0} (${s.feedbackResponseRatePct ?? 0}%)  •  Prosjek: ${s.feedbackSubmittedCount ? `${Number(s.feedbackOverallAverage || 0).toFixed(2)}/5` : "—"}`,
        `${s.feedbackSubmittedCount ?? 0}/${s.feedbackSentCount ?? 0}`,
      ])
    }
    if (showSec("projects_library_polls")) {
      const ls = d.libraryStats || {}
      summaryActRows.push([
        "Projekti, knjižnica (digitalizacija) i glasovanja",
        `Projekti: ${s.activeProjectsCount ?? 0}/${s.projectsCount ?? 0}  •  Nove knjige/časopisi: ${s.newBooksCount ?? 0}/${s.newJournalsCount ?? 0}  •  Digitalizirano ukupno: ${ls.digitizedBooksCount ?? 0}/${ls.totalBooks ?? 0}  •  Glasovanja: ${s.votesCount ?? 0}`,
        `${(s.newBooksCount ?? 0) + (s.newJournalsCount ?? 0) + (s.votesCount ?? 0)}`,
      ])
    }
    if (showSec("archive_board")) {
      summaryActRows.push([
        "Arhiv kontaktiranja i obavijesti tijelima",
        `Kontaktirano članova u razdoblju: ${s.archiveContactedInPeriodCount ?? 0}  •  Obavijesti tijelima društva: ${s.boardAnnouncementsCount ?? 0}`,
        `${(s.archiveContactedInPeriodCount ?? 0) + (s.boardAnnouncementsCount ?? 0)}`,
      ])
    }
    if (showSec("governance_hygiene")) {
      summaryActRows.push([
        "Tijela društva, mandati i higijena baze",
        `Aktivni članovi tijela: ${s.activeBoardMembersCount ?? 0}  •  Mandati pred istekom: ${s.expiringMandatesCount ?? 0}  •  Ne kontaktirati: ${s.doNotContactCount ?? 0}  •  Smeće: ${s.trashedInPeriodCount ?? 0}`,
        `${s.activeBoardMembersCount ?? 0}`,
      ])
    }
    if (showSec("communication_logs")) {
      summaryActRows.push([
        "E-mail komunikacija, nadogradnje i dnevnik",
        `Primljeno: ${s.receivedEmailsCount ?? 0}  •  Poslano: ${s.sentEmailsCount ?? 0}  •  Logovi: ${d.totalLogsCount ?? 0}  •  Verzije sustava: ${s.appVersionsCount ?? 0}`,
        `${d.totalLogsCount ?? 0}`,
      ])
    }
    drawTable(
      [
        { header: "Područje rada", width: 245, align: "left", bold: true },
        { header: "Ključni pokazatelji u razdoblju", width: 395, align: "left", color: COLORS.slate700 },
        { header: "Ukupno", width: CONTENT_W - 640, align: "right", bold: true, color: COLORS.navy },
      ],
      summaryActRows
    )

    const summaryByResearcher = Array.isArray(d.inquiriesByResearcher) ? d.inquiriesByResearcher : []
    if (showSec("research") && summaryByResearcher.length > 0) {
      drawSectionHeader(
        `IV-B. RASPODJELA UPITA PO ISTRAŽIVAČIMA (${summaryByResearcher.length})`,
        `Proslijeđeno: ${s.forwardedInquiriesCount ?? 0} | U postupku: ${s.inProgressInquiriesCount ?? 0} | Zatvoreno u razdoblju: ${s.inquiriesClosedInPeriodCount ?? 0}`
      )
      drawTable(
        [
          { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
          { header: "Istraživač", width: 200, align: "left", bold: true },
          { header: "Proslijeđeno", width: 70, align: "right", bold: true, color: COLORS.navy },
          { header: "U postupku", width: 70, align: "right", color: COLORS.gold },
          { header: "Zatvoreno (razd.)", width: 85, align: "right", color: COLORS.emerald700 },
          { header: "Dodijeljeni predmeti", width: CONTENT_W - 457, align: "left", color: COLORS.slate700 },
        ],
        summaryByResearcher.map((rg: any, idx: number) => [
          `${idx + 1}.`,
          rg.researcherName || "—",
          `${rg.totalAssigned ?? 0}`,
          `${rg.inProgressCount ?? 0}`,
          `${rg.closedInPeriodCount ?? rg.completedCount ?? 0}`,
          (rg.inquiries || []).map((iq: any) => `#${iq.id} (${iq.statusLabel})`).join(", ") || "Predmeti iz ranijih razdoblja",
        ]),
        { fontSize: 7.2 }
      )
    }
  } else {
  // ─── DETALJNI IZVJEŠTAJ ──────────────────────────────────────────────────
  // ─── II. POPIS NOVIH ČLANOVA ─────────────────────────────────────────────
  if (showSec("membership")) {
  const newMembers = d.newMembers || []
  drawSectionHeader(
    `II. POPIS NOVIH ČLANOVA U RAZDOBLJU (${newMembers.length})`,
    `Aktivni članovi: ${s.activeMembers ?? 0} | Dug članarine: ${s.overdueMembers ?? 0} | Ispisani: ${s.inactiveExpelledMembers ?? 0}`
  )
  drawTable(
    [
      { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
      { header: "Ime i prezime", width: 175, align: "left", bold: true },
      { header: "E-pošta", width: 185, align: "left", color: COLORS.slate700 },
      { header: "Telefon", width: 95, align: "left", color: COLORS.slate700 },
      { header: "Br. matice", width: 65, align: "left" },
      { header: "Iskaznica", width: 65, align: "left" },
      { header: "Datum upisa", width: 75, align: "left" },
      { header: "Status", width: CONTENT_W - 692, align: "right", bold: true, color: COLORS.emerald700 },
    ],
    newMembers.map((m: any, idx: number) => [
      `${idx + 1}.`,
      m.name || "—",
      m.email || "—",
      m.phone || "—",
      m.registryNumber || "—",
      m.membershipNumber || "—",
      formatDateDMY(m.joinDate || m.created_at),
      m.status_clana || "AKTIVAN",
    ]),
    { emptyMessage: "U odabranom razdoblju nije bilo novoupisanih članova." }
  )

  // ─── II-B. PONOVNO AKTIVIRANI ČLANOVI ────────────────────────────────────
  drawSectionHeader(
    `II-B. PONOVNO AKTIVIRANI ČLANOVI IZ NEAKTIVNOG / ISPISANOG STATUSA (${reactivatedMembers.length})`,
    `Iz ispisanih/neaktivnih: ${s.reactivatedFromInactiveCount ?? 0} | Iz duga članarine: ${s.reactivatedFromOverdueCount ?? 0}`
  )
  drawTable(
    [
      { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
      { header: "Ime i prezime", width: 165, align: "left", bold: true },
      { header: "Br. matice", width: 65, align: "left" },
      { header: "Prethodni status", width: 135, align: "left", color: COLORS.slate700 },
      { header: "Datum reaktivacije", width: 85, align: "left" },
      { header: "Razlog / Evidencija", width: 195, align: "left", color: COLORS.slate700 },
      { header: "Uplata / Način", width: CONTENT_W - 677, align: "right", bold: true, color: COLORS.emerald700 },
    ],
    reactivatedMembers.map((r: any, idx: number) => [
      `${idx + 1}.`,
      r.name || "—",
      r.registryNumber || r.membershipNumber || "—",
      r.previousStatus || "Neaktivan",
      formatDateDMY(r.reactivatedAt),
      String(r.reason || "—").replace(/→/g, "->"),
      r.method === "uplata" ? `${Number(r.paymentAmount || 0).toFixed(2)} €` : "Ručno",
    ]),
    { emptyMessage: "U odabranom razdoblju nije bilo ponovno aktiviranih članova iz neaktivnog ili ispisanog statusa." }
  )
  }

  // ─── III. EVIDENCIJA UPLATA ČLANARINA I PODSJETNIKA ──────────────────────
  if (showSec("finances")) {
  const payments = d.payments || []
  const pr = d.paymentReminders || {}
  drawSectionHeader(
    `III. EVIDENCIJA UPLATA ČLANARINA I PODSJETNIKA (${payments.length})`,
    `Ukupno: ${Number(s.paymentsTotalAmount || 0).toFixed(2)} € | Naplativost: ${s.collectionRatePct ?? 0}% | 1./2. opomene: ${pr.firstRemindersInPeriod ?? 0}/${pr.secondRemindersInPeriod ?? 0} (konv. ${pr.conversionRatePct ?? 0}%)`
  )
  drawTable(
    [
      { header: "R.br.", width: 35, align: "left", color: COLORS.slate500 },
      { header: "Datum uplate", width: 85, align: "left" },
      { header: "Član (Ime i prezime)", width: 220, align: "left", bold: true },
      { header: "Br. matice", width: 80, align: "left", color: COLORS.slate700 },
      { header: "Opis / Napomena", width: 235, align: "left", color: COLORS.slate700 },
      { header: "Iznos (EUR)", width: CONTENT_W - 655, align: "right", bold: true, color: COLORS.emerald700 },
    ],
    payments.map((p: any, idx: number) => [
      `${idx + 1}.`,
      formatDateDMY(p.date || p.created_at),
      p.memberName || `Član #${p.memberId}`,
      p.registryNumber || "—",
      p.note || "Godišnja članarina",
      `${Number(p.amount || 0).toFixed(2)} €`,
    ]),
    {
      emptyMessage: "U odabranom razdoblju nema evidentiranih uplata članarina.",
      footerRow: {
        label: `UKUPNO ČLANARINE (Naplativost ${s.collectionRatePct ?? 0}% | 1. opomene: ${pr.firstRemindersInPeriod ?? 0}, 2. ljudski podsj.: ${pr.secondRemindersInPeriod ?? 0}, uplatilo nakon: ${pr.convertedAfterReminderCount ?? 0}):`,
        value: `${Number(s.paymentsTotalAmount || 0).toFixed(2)} €`,
      },
    }
  )
  }

  // ─── IV. EVIDENCIJA PRIMLJENIH DONACIJA I LIJEVAK KAMPANJE ───────────────
  if (showSec("donations")) {
  const donations = d.donations || []
  const dc = d.donationsCampaign || {}
  drawSectionHeader(
    `IV. EVIDENCIJA DONACIJA I LIJEVAK KAMPANJE (${donations.length})`,
    `Ukupno: ${Number(s.donationsTotalAmount || 0).toFixed(2)} € | Cilj: ${Number(dc.totalCollectedAllTimeEur || 0).toFixed(2)}/${Number(dc.campaignTargetEur || 0).toFixed(0)} € (${dc.targetProgressPct ?? 0}%)`
  )
  drawTable(
    [
      { header: "Pozivi", width: 95, align: "center", bold: true },
      { header: "AI Podsjetnici", width: 100, align: "center" },
      { header: "Bounce / Odjave", width: 115, align: "center" },
      { header: "Potvrde (Izd./Čeka)", width: 130, align: "center" },
      { header: "Zahvale poslane", width: 115, align: "center" },
      { header: "Konverzija vanjskih", width: CONTENT_W - 555, align: "right", bold: true, color: COLORS.emerald700 },
    ],
    [
      [
        `${dc.initialEmailsSentInPeriod ?? 0}`,
        `${dc.followUpEmailsSentInPeriod ?? 0}`,
        `${dc.bouncedInPeriod ?? 0} / ${dc.optOutsInPeriod ?? 0}`,
        `${dc.receiptsIssuedCount ?? 0} / ${dc.receiptsPendingCount ?? 0}`,
        `${dc.thankYouSentInPeriod ?? 0}`,
        `${dc.conversionRatePct ?? 0}%`,
      ],
    ],
    { fontSize: 7.4 }
  )
  drawTable(
    [
      { header: "R.br.", width: 30, align: "left", color: COLORS.slate500 },
      { header: "Datum", width: 72, align: "left" },
      { header: "Donator (Tvrtka / Osoba / Član)", width: 190, align: "left", bold: true },
      { header: "Način / Potvrda", width: 115, align: "left", color: COLORS.slate700 },
      { header: "E-pošta", width: 145, align: "left", color: COLORS.slate700 },
      { header: "Napomena", width: 120, align: "left", color: COLORS.slate700 },
      { header: "Iznos (EUR)", width: CONTENT_W - 672, align: "right", bold: true, color: COLORS.emerald700 },
    ],
    donations.map((dn: any, idx: number) => [
      `${idx + 1}.`,
      formatDateDMY(dn.donated_at),
      `${dn.name || "—"}${dn.isMemberDonor ? " (Član)" : ""}`,
      `${dn.payment_method || "Transakcijski"}${dn.receipt_issued ? " • Potvrda OK" : ""}`,
      dn.email || "—",
      dn.donation_note || "Donacija za rad društva",
      `${Number(dn.donated_amount || 0).toFixed(2)} €`,
    ]),
    {
      emptyMessage: "U odabranom razdoblju nema evidentiranih donacija.",
      footerRow: {
        label: "UKUPNO PRIMLJENE DONACIJE U RAZDOBLJU:",
        value: `${Number(s.donationsTotalAmount || 0).toFixed(2)} €`,
      },
    }
  )
  }

  // ─── V. ODRŽANE SJEDNICE I VI. PREDAVANJA (S PRISUTNOŠĆU) ────────────────
  if (showSec("events")) {
  const meetings = d.meetings || []
  drawSectionHeader(
    `V. ODRŽANE SJEDNICE (${meetings.length})`,
    `Ukupno prisutnih: ${s.meetingsTotalAttendees ?? 0} (prosjek: ${s.meetingsAvgAttendees ?? 0})`
  )
  drawTable(
    [
      { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
      { header: "Datum i vrijeme", width: 105, align: "left" },
      { header: "Naziv sjednice", width: 235, align: "left", bold: true },
      { header: "Vrsta sjednice", width: 110, align: "left", color: COLORS.slate700 },
      { header: "Lokacija", width: 120, align: "left", color: COLORS.slate700 },
      { header: "Prisutni (Čl.+Gosti)", width: 95, align: "center", bold: true, color: COLORS.navy },
      { header: "Status", width: CONTENT_W - 697, align: "right", bold: true },
    ],
    meetings.map((m: any, idx: number) => [
      `${idx + 1}.`,
      `${formatDateDMY(m.date)}${m.start_time ? ` u ${m.start_time}` : ""}`,
      m.title || "—",
      m.type || "Redovna sjednica",
      m.location || "Sjedište društva",
      `${m.totalAttendeesCount ?? 0} (${m.memberAttendeesCount ?? 0}+${m.externalAttendeesCount ?? 0})`,
      m.status || "održano",
    ]),
    { emptyMessage: "U odabranom razdoblju nije bilo održanih sjednica." }
  )

  const lectures = d.lectures || []
  drawSectionHeader(
    `VI. ODRŽANA PREDAVANJA I DRUŽENJA (${lectures.length})`,
    `Ukupno prisutnih: ${s.lecturesTotalAttendees ?? 0} (prosjek: ${s.lecturesAvgAttendees ?? 0})`
  )
  drawTable(
    [
      { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
      { header: "Datum i vrijeme", width: 105, align: "left" },
      { header: "Naslov predavanja / događanja", width: 220, align: "left", bold: true },
      { header: "Predavač / Voditelj", width: 130, align: "left", color: COLORS.slate700 },
      { header: "Lokacija / Grad", width: 115, align: "left", color: COLORS.slate700 },
      { header: "Prisutni (Čl.+Gosti)", width: 95, align: "center", bold: true, color: COLORS.navy },
      { header: "Status", width: CONTENT_W - 697, align: "right", bold: true },
    ],
    lectures.map((l: any, idx: number) => [
      `${idx + 1}.`,
      `${formatDateDMY(l.date)}${l.start_time ? ` u ${l.start_time}` : ""}`,
      l.title || "—",
      l.host || "—",
      l.location || l.city || "Sjedište društva",
      `${l.totalAttendeesCount ?? 0} (${l.memberAttendeesCount ?? 0}+${l.externalAttendeesCount ?? 0})`,
      l.status || "održano",
    ]),
    { emptyMessage: "U odabranom razdoblju nije bilo održanih predavanja." }
  )
  }

  // ─── VII. E-MAIL KOMUNIKACIJA I KORESPONDENCIJA ──────────────────────────
  if (showSec("communication_logs")) {
  const mailStats = d.mailSendersStats || []
  drawSectionHeader(
    "VII. E-MAIL KOMUNIKACIJA I KORESPONDENCIJA",
    `Sandučić: ${s.gmailMailbox || "Službeni Gmail"} | Primljeno: ${s.receivedEmailsCount ?? 0}${s.receivedEmailsTruncated ? "+" : ""} | Poslano: ${s.sentEmailsCount ?? 0}${s.sentEmailsTruncated ? "+" : ""} | Opomene: ${s.paymentRemindersSent ?? 0}`
  )
  if (mailStats.length > 0) {
    drawTable(
      [
        { header: "R.br.", width: 35, align: "left", color: COLORS.slate500 },
        { header: "Korisnik / Administrator", width: 260, align: "left", bold: true },
        { header: "Uloga u sustavu", width: 160, align: "left", color: COLORS.slate700 },
        { header: "Vrsta komunikacije", width: 180, align: "left", color: COLORS.slate700 },
        { header: "Broj poslanih poruka", width: CONTENT_W - 635, align: "right", bold: true, color: COLORS.navy },
      ],
      mailStats.map((st: any, idx: number) => [
        `${idx + 1}.`,
        st.user_name || "Administrator",
        st.user_role || "admin",
        st.action_type === "reply" ? "Odgovori na poruke" : "Nove poslane poruke",
        `${st.count} poslanih`,
      ])
    )
  } else {
    drawTable([], [], {
      emptyMessage: `Primljeno e-mailova: ${s.receivedEmailsCount ?? 0} | Poslano e-mailova: ${s.sentEmailsCount ?? 0} | Poslano podsjetnika za članarinu: ${s.paymentRemindersSent ?? 0}`,
    })
  }

  // ─── VIII. SAŽETAK KLJUČNIH OPERACIJA I AKTIVNOSTI SUSTAVA ───────────────
  const totalOps = d.totalLogsCount ?? (d.recentLogs?.length || 0)
  const logsByUser = d.logsSummaryByUser || []
  const logsByAction = d.logsSummaryByAction || []
  const logsByCat = d.logsSummaryByCategory || []

  drawSectionHeader(
    "VIII. DNEVNIK KLJUČNIH OPERACIJA I AKTIVNOSTI SUSTAVA (SAŽETAK)",
    `Ukupno zabilježenih operacija u razdoblju: ${totalOps}`
  )

  if (logsByCat.length > 0) {
    ensureSpace(34)
    const catCount = logsByCat.length
    const catGap = 6
    const catW = (CONTENT_W - catGap * (catCount - 1)) / catCount
    const catH = 26
    for (let i = 0; i < catCount; i++) {
      const cx = MARGIN_L + i * (catW + catGap)
      const c = logsByCat[i]
      drawRect(cx, cursorY, catW, catH, COLORS.slate50, COLORS.slate200, 0.5)
      drawText(String(c.category || "").toUpperCase(), cx + 5, cursorY + 10, 6.2, true, COLORS.slate500)
      drawText(`${c.count} radnji (${c.uniqueActionsCount} vrste)`, cx + 5, cursorY + 21, 8, true, COLORS.navy)
    }
    cursorY += catH + 6
  }

  if (logsByUser.length > 0) {
    drawTable(
      [
        { header: "A) Korisnik i uloga", width: 140, align: "left", bold: true },
        { header: "Sažetak izvršenih radnji po vrstama (broj ponavljanja)", width: 440, align: "left", color: COLORS.slate700 },
        { header: "Zadnja aktivnost", width: 110, align: "left", color: COLORS.slate500 },
        { header: "Ukupno", width: CONTENT_W - 690, align: "right", bold: true, color: COLORS.navy },
      ],
      logsByUser.map((u: any) => [
        `${u.userName} (${u.userRole || "korisnik"})`,
        (u.topActions || []).map((a: any) => `${a.action} (${a.count}×)`).join(", "),
        formatDateTimeDMY(u.lastTimestamp),
        `${u.totalCount}`,
      ])
    )
  }

  if (logsByAction.length > 0) {
    drawTable(
      [
        { header: "B) Vrsta operacije", width: 195, align: "left", bold: true },
        { header: "Područje sustava", width: 185, align: "left", color: COLORS.slate500 },
        { header: "Izvršitelji", width: 195, align: "left", color: COLORS.slate700 },
        { header: "Zadnje izvršeno", width: 110, align: "left", color: COLORS.slate500 },
        { header: "Broj radnji", width: CONTENT_W - 685, align: "right", bold: true, color: COLORS.navy },
      ],
      logsByAction.map((act: any) => [
        act.action || "—",
        act.category || "—",
        (act.users || []).join(", "),
        formatDateTimeDMY(act.lastTimestamp),
        `${act.count}×`,
      ])
    )
  }
  }

  // ─── IX. PRIKUPLJENI PODACI ČLANOVA I POPUNJENOST BAZE ───────────────────
  if (showSec("membership")) {
  const submittedForms = Array.isArray(d.submittedMemberForms) ? d.submittedMemberForms : []
  const comp = d.completeness
  if (submittedForms.length > 0 || comp) {
    drawSectionHeader(
      "IX. PRIKUPLJENI PODACI ČLANOVA I POPUNJENOST MATIČNE KNJIGE",
      `Poslane zamolbe: ${s.dataRequestsSentCount || 0}  •  Pogledane forme: ${s.viewedMemberFormsCount || 0}  •  Predane forme: ${submittedForms.length}`
    )
    if (comp) {
      ensureSpace(22)
      drawRect(MARGIN_L, cursorY, CONTENT_W, 18, COLORS.slate50, COLORS.slate200, 0.5)
      drawText(
        `Popunjenost (od ${comp.total} članova): OIB (${comp.withOib}), Rođenje (${comp.withBirthDate}), Mjesto (${comp.withBirthPlace}), Tel (${comp.withPhone}), Zanimanje (${comp.withOccupation}), Iskustvo (${comp.withWorkExperience}), Vještine (${comp.withHobbiesSkills}), Jezici (${comp.withForeignLanguages}), Istraživanja (${comp.withResearchAreas})`,
        MARGIN_L + 6,
        cursorY + 12,
        7.4,
        false,
        COLORS.slate700
      )
      cursorY += 22
    }
    if (submittedForms.length > 0) {
      drawTable(
        [
          { header: "#", width: 30, align: "center" },
          { header: "Član društva", width: 170 },
          { header: "Vrijeme predaje", width: 120 },
          { header: "Dopunjena / ažurirana polja", width: CONTENT_W - 320 },
        ],
        submittedForms.map((f: any, i: number) => [
          String(i + 1),
          f.name || "—",
          formatDateTimeDMY(f.submittedAt),
          (f.updatedFields || []).join(", ") || "Potvrđeni postojeći podaci",
        ])
      )
    }
  }
  }

  // ─── IX-B. RODOSLOVNI UPITI, ZATVORENI PREDMETI, ISTRAŽIVAČI I ANKETA ────
  if (showSec("research")) {
  const periodInquiriesList = Array.isArray(d.inquiries) ? d.inquiries : []
  const closedInquiriesList = Array.isArray(d.closedInquiries) ? d.closedInquiries : []
  const byResearcherList = Array.isArray(d.inquiriesByResearcher) ? d.inquiriesByResearcher : []
  const fbStats = d.inquiryFeedback || {}
  const fbComments = Array.isArray(fbStats.comments) ? fbStats.comments : []
  const avgText = s.feedbackSubmittedCount ? `${Number(s.feedbackOverallAverage || 0).toFixed(2)}/5` : "—"
  const avgDaysText =
    s.avgResolutionDays !== null && s.avgResolutionDays !== undefined
      ? `${s.avgResolutionDays} d.`
      : "—"

  drawSectionHeader(
    "IX-B. RODOSLOVNI UPITI, ZATVORENI PREDMETI I ANKETA ZADOVOLJSTVA",
    `Zaprimljeno: ${s.inquiriesCount ?? 0} | Zatvoreno u razd.: ${s.inquiriesClosedInPeriodCount ?? 0} | Prosj. trajanje: ${avgDaysText} | Ankete: ${avgText}`
  )

  drawTable(
    [
      { header: "R.br.", width: 32, align: "left", color: COLORS.slate500 },
      { header: "Istraživač", width: 195, align: "left", bold: true },
      { header: "Proslijeđeno", width: 70, align: "right", bold: true, color: COLORS.navy },
      { header: "U postupku", width: 70, align: "right", color: COLORS.gold },
      { header: "Zatvoreno (razd.)", width: 85, align: "right", color: COLORS.emerald700 },
      { header: "Dodijeljeni upiti / predmeti", width: CONTENT_W - 452, align: "left", color: COLORS.slate700 },
    ],
    byResearcherList.map((rg: any, idx: number) => [
      `${idx + 1}.`,
      rg.researcherName || "—",
      `${rg.totalAssigned ?? 0}`,
      `${rg.inProgressCount ?? 0}`,
      `${rg.closedInPeriodCount ?? rg.completedCount ?? 0}`,
      (rg.inquiries || []).map((iq: any) => `#${iq.id} ${iq.subject} (${iq.statusLabel})`).join(" | ") || "Zatvoreno iz ranijih razdoblja",
    ]),
    {
      emptyMessage: "U odabranom razdoblju nije bilo upita proslijeđenih istraživačima.",
      fontSize: 7.2,
    }
  )

  if (periodInquiriesList.length > 0) {
    drawTable(
      [
        { header: "#", width: 30, align: "center", color: COLORS.slate500 },
        { header: "Datum", width: 70, align: "left" },
        { header: "Naručitelj", width: 135, align: "left", bold: true },
        { header: "Predmet / Tema zaprimljenog upita", width: 215, align: "left" },
        { header: "Istraživač", width: 120, align: "left", color: COLORS.slate700 },
        { header: "Status postupka", width: 105, align: "left", bold: true },
        { header: "Anketa zadov.", width: CONTENT_W - 675, align: "right" },
      ],
      periodInquiriesList.map((inq: any) => {
        const fbInfo = inq.feedback
        const fbLabel = fbInfo?.submitted_at
          ? `Ocjena ${Number(fbInfo.average_rating || 0).toFixed(1)}/5`
          : fbInfo?.sent_at
          ? "Poslana"
          : "—"
        return [
          `#${inq.id}`,
          formatDateDMY(inq.inquiry_date || inq.created_at),
          inq.requester_name || "—",
          inq.subject || "—",
          inq.assigned_to_name || "Nije dodijeljeno",
          inq.statusLabel || inq.status || "—",
          fbLabel,
        ]
      }),
      { fontSize: 7.1 }
    )
  }

  if (closedInquiriesList.length > 0) {
    drawTable(
      [
        { header: "#", width: 32, align: "center", color: COLORS.slate500 },
        { header: "Zaprimljeno", width: 72, align: "left" },
        { header: "Zatvoreno", width: 72, align: "left", bold: true, color: COLORS.emerald700 },
        { header: "Zatvoreni predmet u razdoblju", width: 235, align: "left", bold: true },
        { header: "Naručitelj", width: 135, align: "left" },
        { header: "Istraživač", width: 135, align: "left", color: COLORS.slate700 },
        { header: "Trajanje", width: CONTENT_W - 681, align: "right", bold: true },
      ],
      closedInquiriesList.map((ci: any) => [
        `#${ci.id}`,
        formatDateDMY(ci.receivedDate),
        formatDateDMY(ci.closedDate),
        `${ci.subject || "—"}${ci.receivedBeforePeriod ? " (raniji upit)" : ""}`,
        ci.requester_name || "—",
        ci.assigned_to_name || "—",
        `${ci.resolutionDays} d.`,
      ]),
      { fontSize: 7.1 }
    )
  }

  const fbQuestions = Array.isArray(fbStats.questionAverages) ? fbStats.questionAverages : []
  if ((s.feedbackSentCount ?? 0) > 0 || (s.feedbackSubmittedCount ?? 0) > 0) {
    const finSup = fbStats.financialSupport || {}
    drawTable(
      [
        { header: "Pitanje iz ankete zadovoljstva korisnika", width: 450, align: "left", bold: true },
        { header: "Broj ocjena", width: 120, align: "right", color: COLORS.slate700 },
        { header: "Prosječna ocjena (1–5)", width: CONTENT_W - 570, align: "right", bold: true, color: COLORS.navy },
      ],
      fbQuestions.map((q: any) => [
        q.shortTitle || q.key,
        `${q.count ?? 0}`,
        q.count > 0 ? `${Number(q.average || 0).toFixed(2)} / 5.00` : "—",
      ]),
      {
        fontSize: 7.4,
        footerRow: {
          label: `Ankete — Poslano: ${fbStats.totalSent ?? 0} | Otvoreno: ${fbStats.totalOpened ?? 0} | Ispunjeno: ${fbStats.totalSubmitted ?? 0} (${fbStats.responseRatePct ?? 0}%) | Fin. podrška: Da=${finSup.da ?? 0}, Možda=${finSup.mozda ?? 0}, Upute=${finSup.paymentInfoSentCount ?? 0}`,
          value: s.feedbackSubmittedCount ? `Prosjek: ${avgText}` : "Bez odgovora",
        },
      }
    )
  }

  if (fbComments.length > 0) {
    drawTable(
      [
        { header: "Predmet i naručitelj", width: 190, align: "left", bold: true },
        { header: "Ocjena", width: 55, align: "center", bold: true, color: COLORS.emerald700 },
        { header: "Komentar korisnika iz ankete", width: CONTENT_W - 245, align: "left", color: COLORS.slate700 },
      ],
      fbComments.slice(0, 15).map((c: any) => [
        `#${c.inquiry_id} ${c.requester_name} (${c.submitted_at ? formatDateDMY(c.submitted_at) : "—"})`,
        c.average_rating ? `${Number(c.average_rating).toFixed(1)}/5` : "—",
        c.comment || "",
      ]),
      { fontSize: 7.1 }
    )
  }
  }

  // ─── X. PROJEKTI, KNJIŽNICA (DIGITALIZACIJA) I GLASOVANJA ────────────────
  if (showSec("projects_library_polls")) {
    const projectsList = Array.isArray(d.projects) ? d.projects : []
    const booksList = Array.isArray(d.books) ? d.books : []
    const journalsList = Array.isArray(d.journals) ? d.journals : []
    const votesList = Array.isArray(d.votes) ? d.votes : []
    const ls = d.libraryStats || {}

    drawSectionHeader(
      "X. PROJEKTI, KNJIŽNICA (DIGITALIZACIJA) I ELEKTRONIČKA GLASOVANJA",
      `Projekti: ${s.activeProjectsCount ?? 0}/${s.projectsCount ?? 0} | Knjige fond: ${ls.totalBooks ?? 0} (Dig: ${ls.digitizedBooksCount ?? 0}) | Glasovanja: ${votesList.length}`
    )

    if (projectsList.length > 0) {
      drawTable(
        [
          { header: "#", width: 28, align: "center", color: COLORS.slate500 },
          { header: "Naziv projekta", width: 255, align: "left", bold: true },
          { header: "Voditelj", width: 155, align: "left", color: COLORS.slate700 },
          { header: "Status", width: 110, align: "left" },
          { header: "Napredak", width: 70, align: "right", bold: true, color: COLORS.emerald700 },
          { header: "Datum početka", width: CONTENT_W - 618, align: "right" },
        ],
        projectsList.slice(0, 25).map((p: any, idx: number) => [
          `${idx + 1}.`,
          p.title || "—",
          p.lead_member_name || "—",
          p.status || "active",
          `${p.progress ?? 0}%`,
          formatDateDMY(p.start_date || p.created_at),
        ]),
        { fontSize: 7.2 }
      )
    }

    drawTable(
      [
        { header: "Knjižnični fond (ukupno)", width: 185, align: "left", bold: true },
        { header: "Dodano u razdoblju", width: 140, align: "center" },
        { header: "Skenirano / Digitalizirano", width: 165, align: "center", bold: true, color: COLORS.navy },
        { header: "Autorska prava (Upit / Sugl.)", width: 155, align: "center" },
        { header: "Posudbe / Vanj. kont.", width: CONTENT_W - 645, align: "right" },
      ],
      [
        [
          `${ls.totalBooks ?? 0} knjiga, ${ls.totalJournals ?? 0} časopisa`,
          `${ls.booksAddedInPeriod ?? booksList.length} knj. / ${ls.journalsAddedInPeriod ?? journalsList.length} čas.`,
          `${ls.scannedBooksCount ?? 0} sken. / ${ls.digitizedBooksCount ?? 0} dig.`,
          `${ls.rightsContactedCount ?? 0} kontakt. / ${ls.rightsConsentCount ?? 0} sugl.`,
          `${ls.activeLoansCount ?? 0} posud. / ${ls.libraryContactsInPeriodCount ?? 0} kont.`,
        ],
      ],
      { fontSize: 7.3 }
    )

    if (booksList.length > 0 || journalsList.length > 0) {
      const libRows: string[][] = [
        ...booksList.map((b: any) => [
          "Knjiga",
          b.title || "—",
          b.author || "—",
          b.year || "—",
          `${b.is_scanned ? "Sken." : "Ne"} / ${b.is_digitized ? "Dig." : "Ne"}`,
          formatDateDMY(b.created_at),
        ]),
        ...journalsList.map((j: any) => [
          "Časopis",
          j.title || "—",
          j.publisher || "—",
          j.issue || "—",
          j.category || "—",
          formatDateDMY(j.created_at),
        ]),
      ]
      drawTable(
        [
          { header: "Vrsta", width: 62, align: "left", bold: true },
          { header: "Naslov knjige / časopisa", width: 255, align: "left", bold: true },
          { header: "Autor / Izdavač", width: 155, align: "left", color: COLORS.slate700 },
          { header: "God. / Svesci", width: 85, align: "left" },
          { header: "Digitalizacija / Područje", width: 120, align: "left" },
          { header: "Dodano", width: CONTENT_W - 677, align: "right" },
        ],
        libRows,
        { fontSize: 7.1 }
      )
    }

    if (votesList.length > 0) {
      drawTable(
        [
          { header: "#", width: 30, align: "center", color: COLORS.slate500 },
          { header: "Predmet glasovanja / ankete", width: 290, align: "left", bold: true },
          { header: "Vodeći izbor / ishod", width: 200, align: "left", color: COLORS.slate700 },
          { header: "Status", width: 85, align: "left" },
          { header: "Glasova", width: 70, align: "right", bold: true, color: COLORS.navy },
          { header: "Datum", width: CONTENT_W - 675, align: "right" },
        ],
        votesList.map((v: any, idx: number) => [
          `${idx + 1}.`,
          v.title || "—",
          v.winningOption || "—",
          v.status || "active",
          `${v.totalCast ?? 0}`,
          formatDateDMY(v.created_at),
        ]),
        { fontSize: 7.2 }
      )
    }
  }

  // ─── XI. ARHIV KONTAKTIRANJA I OBAVIJESTI TIJELIMA DRUŠTVA ────────────────
  if (showSec("archive_board")) {
    const arch = d.archiveSummary || {}
    const archList = Array.isArray(d.archiveContacts) ? d.archiveContacts : []
    const baList = Array.isArray(d.boardAnnouncements) ? d.boardAnnouncements : []
    drawSectionHeader(
      "XI. ARHIV KONTAKTIRANJA ČLANOVA I OBAVIJESTI TIJELIMA DRUŠTVA",
      `Arhiv u razdoblju: ${arch.contactedInPeriodCount ?? 0} (Ukupno: ${arch.totalEverContactedCount ?? 0}) | Obavijesti tijelima: ${baList.length}`
    )
    if (archList.length > 0) {
      drawTable(
        [
          { header: "Datum", width: 75, align: "left" },
          { header: "Kontaktirani član", width: 175, align: "left", bold: true },
          { header: "Ishod kontakta", width: 155, align: "left", color: COLORS.navy },
          { header: "Kontaktirao/la", width: 135, align: "left", color: COLORS.slate700 },
          { header: "Bilješka", width: CONTENT_W - 540, align: "left", color: COLORS.slate700 },
        ],
        archList.slice(0, 20).map((ac: any) => [
          formatDateDMY(ac.contactedAt),
          ac.memberName || "—",
          ac.contactResult || "Kontaktirano",
          ac.updatedByName || "—",
          ac.note || "—",
        ]),
        { fontSize: 7.1 }
      )
    }
    if (baList.length > 0) {
      drawTable(
        [
          { header: "Datum i vrijeme", width: 110, align: "left" },
          { header: "Predmet obavijesti tijelima društva", width: 320, align: "left", bold: true },
          { header: "Pošiljatelj", width: 165, align: "left", color: COLORS.slate700 },
          { header: "Dostavljeno", width: CONTENT_W - 595, align: "right", bold: true, color: COLORS.emerald700 },
        ],
        baList.map((ba: any) => [
          formatDateTimeDMY(ba.sentAt),
          ba.subject || "—",
          ba.senderName || "—",
          `${ba.sentCount ?? 0}/${ba.totalRecipients ?? 0} (${ba.attachmentsCount ?? 0} pril.)`,
        ]),
        { fontSize: 7.2 }
      )
    } else if (archList.length === 0) {
      drawTable([], [], {
        emptyMessage: "U odabranom razdoblju nema evidentiranih arhivskih kontakata niti poslanih obavijesti tijelima.",
      })
    }
  }

  // ─── XII. TIJELA DRUŠTVA, MANDATI I HIGIJENA PODATAKA ─────────────────────
  if (showSec("governance_hygiene")) {
    const gov = d.governance || {}
    const boardList = Array.isArray(gov.activeBoardMembers) ? gov.activeBoardMembers : []
    const expMandates = Array.isArray(gov.expiringMandates) ? gov.expiringMandates : []
    const trashSum = gov.trashSummary || {}
    drawSectionHeader(
      "XII. TIJELA DRUŠTVA, MANDATI I HIGIJENA PODATAKA",
      `Aktivni članovi tijela: ${boardList.length} | Mandati pred istekom: ${expMandates.length} | Ne kontaktirati: ${gov.doNotContactCount ?? 0}`
    )
    drawTable(
      [
        { header: "Ne kontaktirati", width: 110, align: "center", bold: true },
        { header: "Bez e-pošte / OIB-a", width: 145, align: "center" },
        { header: "Adresar (novi)", width: 115, align: "center" },
        { header: "Linkovi (novi)", width: 115, align: "center" },
        { header: "Smeće (Obrisano / Vraćeno)", width: CONTENT_W - 485, align: "right" },
      ],
      [
        [
          `${gov.doNotContactCount ?? 0} članova`,
          `${gov.missingEmailCount ?? 0} / ${gov.missingOibCount ?? 0}`,
          `${(gov.contactsAddedInPeriod || []).length}`,
          `${(gov.linksAddedInPeriod || []).length}`,
          `${trashSum.trashedInPeriodCount ?? 0} / ${trashSum.restoredInPeriodCount ?? 0}`,
        ],
      ],
      { fontSize: 7.3 }
    )
    if (boardList.length > 0) {
      drawTable(
        [
          { header: "#", width: 28, align: "center", color: COLORS.slate500 },
          { header: "Član tijela društva", width: 200, align: "left", bold: true },
          { header: "Aktivne funkcije / uloge", width: 320, align: "left", color: COLORS.navy },
          { header: "E-pošta", width: CONTENT_W - 548, align: "left", color: COLORS.slate700 },
        ],
        boardList.map((bm: any, idx: number) => [
          `${idx + 1}.`,
          bm.name || "—",
          (bm.functions || []).join(", ") || "—",
          bm.email || "—",
        ]),
        { fontSize: 7.1 }
      )
    }
    if (expMandates.length > 0) {
      drawTable(
        [
          { header: "Član društva", width: 200, align: "left", bold: true },
          { header: "Funkcija s mandatom", width: 260, align: "left" },
          { header: "Istek mandata", width: 120, align: "left" },
          { header: "Preostalo", width: CONTENT_W - 580, align: "right", bold: true, color: COLORS.gold },
        ],
        expMandates.map((em: any) => [
          em.memberName || "—",
          em.functionName || "—",
          formatDateDMY(em.endDate),
          em.isExpiredRecently ? `Istekao (${Math.abs(em.daysRemaining)} d.)` : `${em.daysRemaining} dana`,
        ]),
        { fontSize: 7.2 }
      )
    }
  }

  // ─── XIII. PROMJENE I NADOGRADNJE U APLIKACIJI (CHANGELOG) ────────────────
  const appChanges = Array.isArray(d.appChangesInPeriod) ? d.appChangesInPeriod : []
  if (showSec("communication_logs") && appChanges.length > 0) {
    drawSectionHeader(
      "XIII. PROMJENE I NADOGRADNJE U APLIKACIJI („SUSTAV RODOSLOVAC”)",
      `Broj nadogradnji sustava u odabranom razdoblju: ${appChanges.length}`
    )
    const changeRows: string[][] = []
    appChanges.forEach((ver: any) => {
      ;(ver.changes || []).forEach((ch: any) => {
        changeRows.push([
          `${ver.version} (${ver.dateLabel})`,
          String(ch.type || "").toUpperCase(),
          String(ch.text || "").replace(/→/g, "->"),
        ])
      })
    })
    if (changeRows.length > 0) {
      drawTable(
        [
          { header: "Verzija i datum", width: 130 },
          { header: "Vrsta", width: 75 },
          { header: "Opis promjene u aplikaciji", width: CONTENT_W - 205 },
        ],
        changeRows
      )
    }
  }
  } // end detailed report

  // ─── OVJERA I POTPISI ────────────────────────────────────────────────────
  ensureSpace(68)
  cursorY += 12
  drawLine(MARGIN_L, cursorY, PAGE_W - MARGIN_R, cursorY, COLORS.slate200, 0.8)
  cursorY += 14

  drawText("PREDSJEDNIK DRUŠTVA:", MARGIN_L, cursorY, 8, true, COLORS.navy)
  drawText("IZVJEŠĆE SASTAVIO/LA:", PAGE_W - MARGIN_R, cursorY, 8, true, COLORS.navy, "right")

  cursorY += 26
  drawLine(MARGIN_L, cursorY, MARGIN_L + 170, cursorY, COLORS.slate400, 0.7)
  drawLine(PAGE_W - MARGIN_R - 170, cursorY, PAGE_W - MARGIN_R, cursorY, COLORS.slate400, 0.7)

  cursorY += 11
  drawText("M.P. / Potpis", MARGIN_L, cursorY, 7.5, false, COLORS.slate500)
  drawText(`${generatedBy} (${generatedByRole})`, PAGE_W - MARGIN_R, cursorY, 7.5, false, COLORS.slate500, "right")

  // Push final page
  pages.push(currentCommands)

  // Add page numbers & bottom margin footer on all pages
  const totalPages = pages.length
  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const footerCmds: string[] = []
    const footerLineY = PAGE_H - 24
    const footerTextY = PAGE_H - 14

    // Footer divider line
    footerCmds.push(
      `q\n0.50 w\n${fmtColor(COLORS.slate200)} RG\n${MARGIN_L.toFixed(2)} ${pdfY(footerLineY).toFixed(2)} m ${(PAGE_W - MARGIN_R).toFixed(2)} ${pdfY(footerLineY).toFixed(2)} l S\nQ`
    )
    // Left footer text
    footerCmds.push(
      `BT\n${fmtColor(COLORS.slate400)} rg\n/F1 7.00 Tf\n1 0 0 1 ${MARGIN_L.toFixed(2)} ${pdfY(footerTextY).toFixed(2)} Tm\n${encodeCroatianPdfString(
        `Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” Zagreb • Izvješće: ${formatDateDMY(startDate)} – ${formatDateDMY(endDate)}`
      )} Tj\nET`
    )
    // Right footer page number
    const pageLabel = `Format A4 Landscape • Stranica ${pIdx + 1} od ${totalPages}`
    const labelW = measureTextWidth(pageLabel, 7, false)
    footerCmds.push(
      `BT\n${fmtColor(COLORS.slate500)} rg\n/F1 7.00 Tf\n1 0 0 1 ${(PAGE_W - MARGIN_R - labelW).toFixed(2)} ${pdfY(footerTextY).toFixed(2)} Tm\n${encodeCroatianPdfString(pageLabel)} Tj\nET`
    )

    pages[pIdx].push(...footerCmds)
  }

  return assemblePdfDocument(pages, PAGE_W, PAGE_H)
}
