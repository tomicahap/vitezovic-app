"use client"

import { useState, useEffect, useCallback, useRef } from "react"
import { toast } from "sonner"
import { confirmAction } from "@/components/ui/confirm-dialog"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { useMembers } from "@/contexts/members-context"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { formatDateDMY, formatDateTimeDMY, resolveSenderSignoff, buildClientSenderIdentity } from "@/lib/utils"
import {
  Inbox,
  Send,
  Trash2,
  Search,
  RefreshCw,
  PenSquare,
  MailOpen,
  AlertCircle,
  ChevronLeft,
  Star,
  FileText,
  Settings,
  X,
  Reply,
  ReplyAll,
  Forward,
  Loader2,
  Paperclip,
  Download,
  CheckCircle2,
  ShieldAlert,
  Archive,
  RotateCcw,
  Users,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link as LinkIcon,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Eye,
  Lock,
  Plus,
  Sparkles,
  GitMerge,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { InquiryDetailModal, ResearchInquiry } from "@/components/research-inquiries-tab"
import { GmailInquiryLinkModal, type InquiryLinkCandidate } from "@/components/gmail-inquiry-link-modal"
import { GmailAiTriageDialog } from "@/components/gmail-ai-triage-dialog"
import type { GmailTriageResult } from "@/app/api/ai/gmail-triage/route"
import { getInquiryCaseCapabilities, getInquiryPermissions } from "@/lib/inquiry-permissions"
import { CloseActionButton, SaveActionButton } from "@/components/ui/action-bar"
import { publishGmailUnreadCount, adjustGmailUnreadCount } from "@/lib/gmail-unread-client"

interface ParsedAttachment {
  attachmentId: string
  filename: string
  mimeType: string
  size: number
  contentId?: string
  isInline?: boolean
  inlineDataUrl?: string
}

interface GmailTemplate {
  id: string
  draftId?: string
  name: string
  subject: string
  snippet: string
  html: string
  text: string
  internalDate?: number
  isStandaloneTemplate?: boolean
}

interface EmailSenderInfo {
  userName: string
  userRole?: string
  userColor?: string
  actionType?: string
  sentAt: string
}

interface EmailReaderInfo {
  userName: string
  userRole?: string
  readAt: string
}

interface EmailMessage {
  readBy?: EmailReaderInfo[]
  threadReaders?: Array<EmailReaderInfo & { messageId: string }>
  id: string
  threadId: string
  sentBy?: EmailSenderInfo | null
  threadSenders?: Array<EmailSenderInfo & { messageId: string }>
  inquiryInfo?: {
    id: number
    status: string
    subject: string
    assigned_to_name?: string | null
    isSupplement?: boolean
    sourceCount?: number
  } | null
  snippet: string
  from: string
  to: string
  cc?: string
  bcc?: string
  replyTo?: string
  subject: string
  date: string
  messageId?: string
  references?: string
  inReplyTo?: string
  unread: boolean
  starred?: boolean
  hasAttachments?: boolean
  internalDate?: number
  labelIds: string[]
  body?: { text: string; html: string }
  attachments?: ParsedAttachment[]
}

interface OutgoingAttachment {
  filename: string
  mimeType: string
  size: number
  contentBase64: string
}

const FOLDERS = [
  { id: "INBOX", label: "Primljeno", icon: Inbox },
  { id: "STARRED", label: "Sa zvjezdicom", icon: Star },
  { id: "SENT", label: "Poslano", icon: Send },
  { id: "DRAFT", label: "Skice", icon: FileText },
  { id: "SPAM", label: "Spam", icon: ShieldAlert },
  { id: "TRASH", label: "Smeće", icon: Trash2 },
  { id: "ALL", label: "Sva pošta", icon: Archive },
]

function formatDate(dateStr: string) {
  if (!dateStr) return ""
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return formatDateDMY(dateStr, dateStr)
    const now = new Date()
    const isToday = d.toDateString() === now.toDateString()
    if (isToday) {
      return d.toLocaleTimeString("hr-HR", { hour: "2-digit", minute: "2-digit" })
    }
    return formatDateDMY(d, dateStr)
  } catch {
    return dateStr
  }
}

function formatFullDateTime(dateStr: string) {
  if (!dateStr) return ""
  return formatDateTimeDMY(dateStr, dateStr)
}

function getRoleBadgeColor(role?: string, customColor?: string) {
  if (customColor) return customColor
  const lower = (role || "").toLowerCase()
  if (lower.includes("admin")) return "bg-blue-100 text-blue-800 border-blue-300"
  if (lower.includes("blagajn") || lower.includes("treasurer")) return "bg-amber-100 text-amber-800 border-amber-300"
  if (lower.includes("tajn") || lower.includes("secretary")) return "bg-emerald-100 text-emerald-800 border-emerald-300"
  if (lower.includes("predsjed") || lower.includes("president")) return "bg-purple-100 text-purple-800 border-purple-300"
  return "bg-slate-100 text-slate-800 border-slate-300"
}

function formatSender(from: string) {
  if (!from) return "(nepoznat pošiljatelj)"
  const match = from.match(/^"?([^"<]+)"?\s*<.*>$/)
  return match ? match[1].trim() : from.replace(/<.*>/, "").trim() || from
}

function extractEmailAddress(raw: string): string {
  if (!raw) return ""
  const match = raw.match(/<([^>]+)>/)
  return match ? match[1].trim() : raw.trim()
}

function getInitials(from: string): string {
  const name = formatSender(from)
  const parts = name.replace(/[^a-zA-ZčćžšđČĆŽŠĐ0-9\s]/g, "").trim().split(/\s+/)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  return name.slice(0, 2).toUpperCase() || "?"
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function buildInitialEditorHtml(
  signatureHtml?: string,
  initialTextOrHtml?: string,
  senderSignoffHtml?: string
): string {
  const bodyPart = initialTextOrHtml
    ? initialTextOrHtml.includes("<")
      ? initialTextOrHtml
      : initialTextOrHtml.replace(/\n/g, "<br/>")
    : '<div data-body-start="true"><br/></div>'

  // Ako je predani HTML već prenesen (npr. PopOut iz inline odgovora) i već ima potpis, zadrži ga
  if (
    initialTextOrHtml &&
    (initialTextOrHtml.includes('class="gmail_signature"') ||
      initialTextOrHtml.includes("data-hrd-sender-signoff"))
  ) {
    return bodyPart
  }

  const combinedSignatureParts = [
    senderSignoffHtml?.trim() || "",
    signatureHtml?.trim() || "",
  ].filter(Boolean)

  if (combinedSignatureParts.length === 0) {
    return bodyPart
  }

  return `${bodyPart}<br/><div class="gmail_signature" style="margin-top:12px;color:#475569;">--<br/>${combinedSignatureParts.join(
    ""
  )}</div>`
}

function focusEditorAtStart(editorEl: HTMLDivElement | null) {
  if (!editorEl || typeof window === "undefined") return
  try {
    editorEl.focus({ preventScroll: false })
    editorEl.scrollTop = 0
    const selection = window.getSelection()
    if (!selection) return
    const range = document.createRange()
    const bodyStartNode = editorEl.querySelector("[data-body-start='true']") || editorEl.firstChild
    if (bodyStartNode) {
      range.setStart(bodyStartNode, 0)
    } else {
      range.setStart(editorEl, 0)
    }
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)
  } catch {}
}

function cleanTemplateHtml(template: GmailTemplate, stripSignature: boolean): string {
  const rawHtml = template.html?.trim()
    ? template.html
    : (template.text || template.snippet || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\n/g, "<br/>")

  if (typeof document === "undefined") return rawHtml
  const temp = document.createElement("div")
  temp.innerHTML = rawHtml

  if (stripSignature) {
    temp.querySelectorAll(".gmail_signature, [data-smartmail='gmail_signature']").forEach((el) => {
      const prev = el.previousElementSibling
      if (prev && prev.tagName === "BR") prev.remove()
      el.remove()
    })
  }
  return temp.innerHTML.trim()
}

function insertTemplateIntoEditor(editorEl: HTMLDivElement | null, template: GmailTemplate) {
  if (!editorEl) return
  const sigEl = editorEl.querySelector(".gmail_signature")
  const cleanedHtml = cleanTemplateHtml(template, Boolean(sigEl))
  if (!cleanedHtml) return

  const clone = editorEl.cloneNode(true) as HTMLDivElement
  clone.querySelectorAll(".gmail_signature").forEach((el) => el.remove())
  const existingTextBeforeSig = (clone.textContent || "").trim()
  const hasImagesBeforeSig = clone.querySelectorAll("img").length > 0

  const wrapper = document.createElement("div")
  wrapper.innerHTML = cleanedHtml

  if (sigEl) {
    if (!existingTextBeforeSig && !hasImagesBeforeSig) {
      while (editorEl.firstChild && editorEl.firstChild !== sigEl) {
        editorEl.removeChild(editorEl.firstChild)
      }
      const frag = document.createDocumentFragment()
      while (wrapper.firstChild) {
        frag.appendChild(wrapper.firstChild)
      }
      frag.appendChild(document.createElement("br"))
      editorEl.insertBefore(frag, sigEl)
    } else {
      const frag = document.createDocumentFragment()
      frag.appendChild(document.createElement("br"))
      while (wrapper.firstChild) {
        frag.appendChild(wrapper.firstChild)
      }
      frag.appendChild(document.createElement("br"))
      editorEl.insertBefore(frag, sigEl)
    }
  } else {
    if (!existingTextBeforeSig && !hasImagesBeforeSig) {
      editorEl.innerHTML = cleanedHtml
    } else {
      editorEl.insertAdjacentHTML("beforeend", `<br/>${cleanedHtml}`)
    }
  }
  editorEl.focus()
}

function extractEditorBodyWithoutSignature(editorEl: HTMLDivElement | null): string {
  if (!editorEl) return ""
  const clone = editorEl.cloneNode(true) as HTMLDivElement
  clone.querySelectorAll(".gmail_signature, [data-smartmail='gmail_signature']").forEach((el) => {
    const prev = el.previousElementSibling
    if (prev && prev.tagName === "BR") prev.remove()
    el.remove()
  })
  return clone.innerHTML.trim()
}

/**
 * Gmail Templates (Predlošci / Canned Responses) Picker & Manager
 */
function GmailTemplatePicker({
  mailbox,
  templates,
  loading,
  onRefresh,
  onSelectTemplate,
  getCurrentEditorHtml,
  defaultNewTemplateName = "",
}: {
  mailbox: string
  templates: GmailTemplate[]
  loading: boolean
  onRefresh: () => void
  onSelectTemplate: (template: GmailTemplate) => void
  getCurrentEditorHtml?: () => string
  defaultNewTemplateName?: string
}) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState("")
  const [showSaveForm, setShowSaveForm] = useState(false)
  const [newTemplateName, setNewTemplateName] = useState("")
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [saveError, setSaveError] = useState("")
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [open])

  const filteredTemplates = templates.filter((t) => {
    if (!filter.trim()) return true
    const q = filter.toLowerCase()
    return (
      t.name.toLowerCase().includes(q) ||
      t.subject.toLowerCase().includes(q) ||
      t.snippet.toLowerCase().includes(q)
    )
  })

  const handleSaveNewTemplate = async () => {
    const name = newTemplateName.trim()
    if (!name) {
      setSaveError("Unesite naziv predloška.")
      return
    }
    const htmlBody = getCurrentEditorHtml ? getCurrentEditorHtml() : ""
    if (!htmlBody || !htmlBody.replace(/<[^>]+>/g, "").trim()) {
      setSaveError("Napišite tekst poruke u editoru prije spremanja predloška.")
      return
    }

    setSaving(true)
    setSaveError("")
    try {
      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save-template",
          mailbox,
          subject: name,
          htmlBody,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri spremanju predloška.")
      setShowSaveForm(false)
      setNewTemplateName("")
      onRefresh()
    } catch (e: any) {
      setSaveError(e.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteTemplate = async (e: React.MouseEvent, t: GmailTemplate) => {
    e.stopPropagation()
    if (!(await confirmAction(`Želite li obrisati predložak "${t.name}" s Gmaila?`))) return
    setDeletingId(t.id)
    try {
      await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete-template",
          mailbox,
          messageId: t.id,
          draftId: t.draftId,
        }),
      })
      onRefresh()
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) {
            setShowSaveForm(false)
            setSaveError("")
            setNewTemplateName(defaultNewTemplateName)
          }
        }}
        className="gap-1.5 text-xs rounded-full"
        title="Umetni predložak odgovora s Gmaila"
      >
        <FileText className="h-3.5 w-3.5 text-[#0b57d0]" />
        <span>Predlošci</span>
        {templates.length > 0 && (
          <span className="ml-0.5 rounded-full bg-[#d3e3fd] text-[#041e49] px-1.5 py-0 text-[10px] font-bold">
            {templates.length}
          </span>
        )}
      </Button>

      {open && (
        <div className="absolute bottom-full left-0 mb-2 w-80 sm:w-96 rounded-2xl border border-border bg-white shadow-2xl z-50 overflow-hidden flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#1B2B36] text-white">
            <div className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5 text-[#CEA369]" />
              <span className="text-xs font-semibold">Gmail predlošci odgovora</span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="p-1 rounded hover:bg-white/10 transition-colors"
                title="Osvježi predloške s Gmaila"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1 rounded hover:bg-white/10 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Search filter (if > 3 templates) */}
          {templates.length > 3 && (
            <div className="p-2 border-b border-border bg-slate-50">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Pretraži predloške..."
                  className="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border border-border bg-white outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>
          )}

          {/* Templates list */}
          <div className="max-h-64 overflow-y-auto divide-y divide-border/60">
            {loading && templates.length === 0 ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Dohvaćanje predložaka s Gmaila...</span>
              </div>
            ) : filteredTemplates.length === 0 ? (
              <div className="p-4 text-center space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  {templates.length === 0
                    ? "Nema spremljenih predložaka na Gmailu"
                    : "Nema predložaka za traženi pojam"}
                </p>
                {templates.length === 0 && (
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Predloške možete postaviti u Gmailu (Više opcija ⋮ → Predlošci → Spremi skicu kao
                    predložak) ili spremiti trenutnu poruku pomoću gumba ispod.
                  </p>
                )}
              </div>
            ) : (
              filteredTemplates.map((t) => (
                <div
                  key={t.id}
                  onClick={() => {
                    onSelectTemplate(t)
                    setOpen(false)
                  }}
                  className="group flex items-start justify-between gap-2 px-3.5 py-2.5 hover:bg-[#f2f6fc] cursor-pointer transition-colors text-left"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {t.name}
                      </span>
                      {!t.isStandaloneTemplate && (
                        <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 shrink-0">
                          Skica
                        </Badge>
                      )}
                    </div>
                    {t.snippet && (
                      <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                        {t.snippet}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => handleDeleteTemplate(e, t)}
                    disabled={deletingId === t.id}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all shrink-0"
                    title="Obriši predložak s Gmaila"
                  >
                    {deletingId === t.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Save current editor content as a new Gmail template */}
          {getCurrentEditorHtml && (
            <div className="p-2.5 bg-slate-50 border-t border-border">
              {!showSaveForm ? (
                <button
                  type="button"
                  onClick={() => {
                    setNewTemplateName(defaultNewTemplateName)
                    setSaveError("")
                    setShowSaveForm(true)
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-medium text-[#0b57d0] hover:bg-[#d3e3fd]/60 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Spremi trenutni tekst kao novi predložak</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={newTemplateName}
                    onChange={(e) => setNewTemplateName(e.target.value)}
                    placeholder="Naziv predloška (npr. Potvrda uplate)"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border bg-white outline-none focus:ring-1 focus:ring-primary"
                    autoFocus
                  />
                  {saveError && <p className="text-[11px] text-destructive">{saveError}</p>}
                  <div className="flex items-center justify-end gap-2">
                    <CloseActionButton
                      label="Odustani"
                      size="sm"
                      onClick={() => setShowSaveForm(false)}
                    />
                    <SaveActionButton
                      label="Spremi na Gmail"
                      size="sm"
                      loading={saving}
                      onClick={handleSaveNewTemplate}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface ComposeInitialData {
  mode?: "new" | "reply" | "replyAll" | "forward"
  to?: string
  cc?: string
  bcc?: string
  subject?: string
  bodyHtml?: string
  quotedHtml?: string
  quotedHeader?: string
  inReplyTo?: string
  references?: string
  threadId?: string
}

/**
 * Safe, auto-resizing iframe renderer for email HTML so external images, inline CID images,
 * and rich newsletter/signature layouts render identically to Gmail.
 */
function EmailHtmlFrame({ html }: { html: string }) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [height, setHeight] = useState(260)

  const updateHeight = useCallback(() => {
    const doc = iframeRef.current?.contentDocument
    if (!doc || !doc.body) return
    const newHeight = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight, 140)
    setHeight(newHeight + 20)
  }, [])

  useEffect(() => {
    const iframe = iframeRef.current
    if (!iframe) return
    const doc = iframe.contentDocument
    if (!doc) return

    const fullDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="referrer" content="no-referrer" />
  <base target="_blank" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: #1e293b;
      background: transparent;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    img {
      max-width: 100%;
      height: auto;
    }
    a {
      color: #2563eb;
    }
    blockquote {
      margin: 8px 0 8px 8px;
      padding-left: 12px;
      border-left: 2px solid #cbd5e1;
      color: #475569;
    }
    pre {
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>${html}</body>
</html>`

    doc.open()
    doc.write(fullDoc)
    doc.close()

    updateHeight()
    const imgs = Array.from(doc.images || [])
    imgs.forEach((img) => {
      img.addEventListener("load", updateHeight)
      img.addEventListener("error", updateHeight)
    })

    const timer1 = setTimeout(updateHeight, 150)
    const timer2 = setTimeout(updateHeight, 600)
    return () => {
      clearTimeout(timer1)
      clearTimeout(timer2)
    }
  }, [html, updateHeight])

  return (
    <iframe
      ref={iframeRef}
      title="Sadržaj e-pošte"
      style={{ height: `${height}px` }}
      className="w-full border-0 bg-transparent block"
      onLoad={updateHeight}
    />
  )
}

/**
 * Gmail-style Rich HTML Editor with formatting toolbar and inline image support
 */
function GmailRichEditor({
  editorRef,
  initialHtml,
  minHeight = "200px",
  placeholder = "Napišite poruku...",
  autoFocusStart = false,
  focusTrigger,
}: {
  editorRef: React.RefObject<HTMLDivElement | null>
  initialHtml: string
  minHeight?: string
  placeholder?: string
  autoFocusStart?: boolean
  focusTrigger?: any
}) {
  const inlineImageInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = initialHtml
    }
  }, [initialHtml, editorRef])

  useEffect(() => {
    if (!autoFocusStart) return
    let timerId: number | null = null
    const rafId = window.requestAnimationFrame(() => {
      focusEditorAtStart(editorRef.current)
      timerId = window.setTimeout(() => focusEditorAtStart(editorRef.current), 60)
    })
    return () => {
      window.cancelAnimationFrame(rafId)
      if (timerId !== null) window.clearTimeout(timerId)
    }
  }, [autoFocusStart, focusTrigger, initialHtml, editorRef])

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus()
    document.execCommand(command, false, value)
  }

  const handleInsertLink = () => {
    const url = window.prompt("Unesite URL poveznice (npr. https://rodoslovlje.hr):", "https://")
    if (url && url.trim()) {
      exec("createLink", url.trim())
    }
  }

  const handleInsertInlineImage = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      if (dataUrl && editorRef.current) {
        exec("insertImage", dataUrl)
        setTimeout(() => {
          if (!editorRef.current) return
          const imgs = editorRef.current.querySelectorAll<HTMLImageElement>("img")
          imgs.forEach((img) => {
            if (img.src === dataUrl || img.src.startsWith("data:")) {
              if (!img.alt) img.alt = file.name
              img.setAttribute("data-filename", file.name)
              img.style.maxWidth = "100%"
              img.style.height = "auto"
            }
          })
        }, 50)
      }
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="flex flex-col flex-1">
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        style={{ minHeight }}
        className="flex-1 px-4 py-3 text-sm text-slate-900 bg-white outline-none overflow-y-auto leading-relaxed prose prose-sm max-w-none [&_img]:max-w-full [&_img]:h-auto"
      />

      {/* Formatting Toolbar (Gmail bottom style) – sticky so it never scrolls away */}
      <div className="sticky bottom-[var(--gm-action-h,0px)] z-10 flex flex-wrap items-center gap-0.5 px-3 py-1.5 bg-slate-50 dark:bg-zinc-900 border-t border-border text-slate-600">
        <button
          type="button"
          onClick={() => exec("bold")}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Podebljano (Bold)"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec("italic")}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Kurziv (Italic)"
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec("underline")}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Podcrtano (Underline)"
        >
          <Underline className="h-3.5 w-3.5" />
        </button>
        <div className="h-4 w-px bg-border mx-1" />
        <button
          type="button"
          onClick={() => exec("insertUnorderedList")}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Natuknice"
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => exec("insertOrderedList")}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Numerirani popis"
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>
        <div className="h-4 w-px bg-border mx-1" />
        <button
          type="button"
          onClick={handleInsertLink}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Umetni poveznicu"
        >
          <LinkIcon className="h-3.5 w-3.5" />
        </button>
        <input
          ref={inlineImageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) handleInsertInlineImage(file)
            e.target.value = ""
          }}
        />
        <button
          type="button"
          onClick={() => inlineImageInputRef.current?.click()}
          className="p-1.5 rounded hover:bg-slate-200/70 transition-colors"
          title="Umetni sliku u tekst poruke"
        >
          <ImageIcon className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

/**
 * Gmail-like Floating / Modal Compose Window
 */
function ComposeDialog({
  open,
  onClose,
  mailbox,
  signatureHtml,
  initial,
  templates,
  templatesLoading,
  onRefreshTemplates,
  onSent,
}: {
  open: boolean
  onClose: () => void
  mailbox: string
  signatureHtml: string
  initial?: ComposeInitialData
  templates: GmailTemplate[]
  templatesLoading: boolean
  onRefreshTemplates: () => void
  onSent: () => void
}) {
  const { members } = useMembers()
  const { user } = useAuth()
  const { settings } = useSettings()
  const editorRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [to, setTo] = useState(initial?.to ?? "")
  const [cc, setCc] = useState(initial?.cc ?? "")
  const [bcc, setBcc] = useState(initial?.bcc ?? "")
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initial?.cc || initial?.bcc))
  const [subject, setSubject] = useState(initial?.subject ?? "")
  const [showQuoted, setShowQuoted] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const [showMemberPicker, setShowMemberPicker] = useState(false)

  const senderSignoff = resolveSenderSignoff(user, members, settings?.adminName)
  const initialEditorContent = buildInitialEditorHtml(
    signatureHtml,
    initial?.bodyHtml,
    senderSignoff.html
  )

  useEffect(() => {
    setTo(initial?.to ?? "")
    setCc(initial?.cc ?? "")
    setBcc(initial?.bcc ?? "")
    setShowCcBcc(Boolean(initial?.cc || initial?.bcc))
    setSubject(initial?.subject ?? "")
    setShowQuoted(Boolean(initial?.mode === "forward"))
    setAttachments([])
    setError("")
    setShowMemberPicker(false)
  }, [initial, open])

  if (!open) return null

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const newAttachments: OutgoingAttachment[] = []

    for (const file of Array.from(files)) {
      if (file.size > 18 * 1024 * 1024) {
        setError(`Datoteka "${file.name}" je prevelika (maksimalno 18 MB).`)
        continue
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = (reader.result as string) || ""
          const clean = result.includes(",") ? result.split(",")[1] : result
          resolve(clean)
        }
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      newAttachments.push({
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        contentBase64: base64,
      })
    }

    setAttachments((prev) => [...prev, ...newAttachments])
  }

  const addRecipient = (email: string) => {
    if (!email) return
    const current = to
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (!current.includes(email)) {
      setTo([...current, email].join(", "))
    }
  }

  const handleSend = async () => {
    if (!to.trim()) {
      setError("Primatelj (Za) je obavezan.")
      return
    }
    setSending(true)
    setError("")
    try {
      const editorHtml = editorRef.current?.innerHTML || ""
      const quotedBlock =
        initial?.quotedHtml
          ? `<br/><div class="gmail_quote"><div dir="ltr" style="color:#64748b;font-size:12px;margin-bottom:6px;">${
              initial.quotedHeader || ""
            }</div><blockquote style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex;">${
              initial.quotedHtml
            }</blockquote></div>`
          : ""

      const finalHtml = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6;color:#1e293b;">${editorHtml}${quotedBlock}</div>`

      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "send",
          mailbox,
          sender: buildClientSenderIdentity(user, members, settings),
          to: to.trim(),
          cc: cc.trim() || undefined,
          bcc: bcc.trim() || undefined,
          subject: subject.trim() || "(bez naslova)",
          htmlBody: finalHtml,
          inReplyTo: initial?.inReplyTo,
          references: initial?.references,
          threadId: initial?.threadId,
          attachments,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri slanju poruke.")
      toast.success("E-mail poruka je uspješno poslana!")
      onSent()
      onClose()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  const activeMembersWithEmail = members.filter((m) => m.email && m.email.includes("@"))

  return (
    <div
      className={`fixed inset-0 z-50 flex ${
        maximized
          ? "items-center justify-center p-2 sm:p-6 bg-black/40"
          : "items-end sm:items-end justify-center sm:justify-end p-0 sm:px-6 sm:pb-0 pointer-events-none"
      }`}
    >
      <div
        className={`pointer-events-auto border border-border bg-card shadow-2xl flex flex-col overflow-hidden transition-all ${
          maximized
            ? "w-full max-w-5xl h-[90vh] rounded-2xl"
            : "w-full sm:w-[640px] max-h-[88vh] rounded-t-2xl"
        }`}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-2.5 bg-[#1B2B36] text-white">
          <div className="flex items-center gap-2 min-w-0">
            <PenSquare className="h-4 w-4 text-[#CEA369] shrink-0" />
            <span className="font-semibold text-sm truncate">
              {subject ? subject : "Nova poruka"}{" "}
              <span className="text-[#CEA369] font-normal text-xs">({mailbox})</span>
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMaximized((v) => !v)}
              className="hover:opacity-75 transition-opacity p-1"
              title={maximized ? "Smanji prozor" : "Proširi prozor"}
            >
              {maximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
            <button type="button" onClick={onClose} className="hover:opacity-75 transition-opacity p-1">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Fields */}
        <div className="flex flex-col divide-y divide-border flex-1 min-h-0 overflow-y-auto bg-white">
          <div className="flex items-center px-4 py-2 gap-2">
            <span className="text-xs font-semibold text-muted-foreground w-12 shrink-0">Za:</span>
            <input
              type="text"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="primatelj@example.com (više adresa odvojite zarezom)"
              className="flex-1 text-sm bg-transparent outline-none"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowMemberPicker((v) => !v)}
                className="text-[11px] font-medium text-primary hover:underline flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-muted"
                title="Odaberi člana društva"
              >
                <Users className="h-3 w-3" /> Članovi
              </button>
              {!showCcBcc && (
                <button
                  type="button"
                  onClick={() => setShowCcBcc(true)}
                  className="text-[11px] font-medium text-muted-foreground hover:text-foreground px-1"
                >
                  CC / BCC
                </button>
              )}
            </div>
          </div>

          {showMemberPicker && (
            <div className="px-4 py-2.5 bg-slate-50 max-h-36 overflow-y-auto space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  Kliknite na člana za dodavanje u primatelje:
                </span>
                <button
                  type="button"
                  onClick={() => setShowMemberPicker(false)}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Zatvori
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeMembersWithEmail.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => addRecipient(m.email)}
                    className="text-[11px] bg-white hover:bg-primary/10 border border-border rounded-full px-2.5 py-0.5 transition-colors"
                  >
                    {m.name} &lt;{m.email}&gt;
                  </button>
                ))}
              </div>
            </div>
          )}

          {showCcBcc && (
            <>
              <div className="flex items-center px-4 py-2 gap-2">
                <span className="text-xs font-semibold text-muted-foreground w-12 shrink-0">CC:</span>
                <input
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="Kopija (CC)"
                  className="flex-1 text-sm bg-transparent outline-none"
                />
              </div>
              <div className="flex items-center px-4 py-2 gap-2">
                <span className="text-xs font-semibold text-muted-foreground w-12 shrink-0">BCC:</span>
                <input
                  type="text"
                  value={bcc}
                  onChange={(e) => setBcc(e.target.value)}
                  placeholder="Skrivena kopija (BCC)"
                  className="flex-1 text-sm bg-transparent outline-none"
                />
              </div>
            </>
          )}

          <div className="flex items-center px-4 py-2 gap-2">
            <span className="text-xs font-semibold text-muted-foreground w-12 shrink-0">Naslov:</span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Naslov poruke"
              className="flex-1 text-sm font-medium bg-transparent outline-none"
            />
          </div>

          {/* Rich Editor */}
          <GmailRichEditor
            editorRef={editorRef}
            initialHtml={initialEditorContent}
            minHeight={maximized ? "360px" : "240px"}
            autoFocusStart={open}
            focusTrigger={`${open}-${initial?.mode || "new"}-${initial?.to || ""}`}
          />

          {/* Quoted original message toggle (Gmail "..." button) */}
          {initial?.quotedHtml && (
            <div className="px-4 py-2 bg-white border-t border-border/50">
              <button
                type="button"
                onClick={() => setShowQuoted((v) => !v)}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-xs text-slate-600"
                title={showQuoted ? "Sakrij citiranu poruku" : "Prikaži citiranu poruku"}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {showQuoted && (
                <div className="mt-2 pl-3 border-l-2 border-slate-300 text-xs text-slate-600 max-h-48 overflow-y-auto">
                  {initial.quotedHeader && <p className="mb-1 font-medium">{initial.quotedHeader}</p>}
                  <div dangerouslySetInnerHTML={{ __html: initial.quotedHtml }} />
                </div>
              )}
            </div>
          )}

          {/* Attachments list */}
          {attachments.length > 0 && (
            <div className="px-4 py-2.5 bg-slate-50 space-y-1.5">
              <p className="text-[11px] font-semibold text-muted-foreground">
                Priložene datoteke ({attachments.length}):
              </p>
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.filename}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1 text-xs"
                  >
                    <Paperclip className="h-3 w-3 text-muted-foreground shrink-0" />
                    <span className="truncate max-w-[200px] font-medium">{att.filename}</span>
                    <span className="text-[10px] text-muted-foreground">({formatBytes(att.size)})</span>
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-muted-foreground hover:text-destructive ml-1"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="px-4 py-2 text-xs text-destructive bg-destructive/10 flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Footer – outside the scroll area, always pinned to the bottom */}
        <div className="sticky bottom-0 z-20 shrink-0 w-full flex items-center justify-between px-4 py-2.5 border-t border-border bg-white dark:bg-zinc-900 shadow-md">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={handleSend}
              disabled={sending}
              size="sm"
              className="gap-2 rounded-full px-5 bg-[#0b57d0] hover:bg-[#0842a0] text-white font-semibold"
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {sending ? "Slanje..." : "Pošalji"}
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                handleFileChange(e.target.files)
                e.target.value = ""
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              className="gap-1.5 text-xs rounded-full"
            >
              <Paperclip className="h-3.5 w-3.5" /> Priloži datoteku
            </Button>

            <GmailTemplatePicker
              mailbox={mailbox}
              templates={templates}
              loading={templatesLoading}
              onRefresh={onRefreshTemplates}
              onSelectTemplate={(tpl) => {
                insertTemplateIntoEditor(editorRef.current, tpl)
                if (!subject.trim() && tpl.subject.trim()) {
                  setSubject(tpl.subject.trim())
                }
              }}
              getCurrentEditorHtml={() => extractEditorBodyWithoutSignature(editorRef.current)}
              defaultNewTemplateName={subject}
            />
          </div>

          <Button variant="ghost" size="sm" onClick={onClose} title="Odbaci skicu">
            <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * Real Gmail-style Inline Reply / Reply All / Forward box rendered directly under the message
 */
function InlineReplyBox({
  msg,
  mailbox,
  signatureHtml,
  initialMode,
  templates,
  templatesLoading,
  onRefreshTemplates,
  onClose,
  onSent,
  onPopOut,
}: {
  msg: EmailMessage
  mailbox: string
  signatureHtml: string
  initialMode: "reply" | "replyAll" | "forward"
  templates: GmailTemplate[]
  templatesLoading: boolean
  onRefreshTemplates: () => void
  onClose: () => void
  onSent: () => void
  onPopOut: (data: ComposeInitialData) => void
}) {
  const { user } = useAuth()
  const { members } = useMembers()
  const { settings } = useSettings()
  const boxRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const replyToAddress = extractEmailAddress(msg.replyTo || msg.from)
  const computeRecipients = (mode: "reply" | "replyAll" | "forward") => {
    if (mode === "forward") return { to: "", cc: "" }
    if (mode === "reply") return { to: replyToAddress, cc: "" }
    const allTo = [replyToAddress, msg.to]
      .filter(Boolean)
      .join(", ")
      .split(",")
      .map((s) => extractEmailAddress(s))
      .filter((addr) => addr && addr.toLowerCase() !== mailbox.toLowerCase())
    return {
      to: Array.from(new Set(allTo)).join(", ") || replyToAddress,
      cc: msg.cc || "",
    }
  }

  const initialRecips = computeRecipients(initialMode)
  const [mode, setMode] = useState<"reply" | "replyAll" | "forward">(initialMode)
  const [to, setTo] = useState(initialRecips.to)
  const [cc, setCc] = useState(initialRecips.cc)
  const [bcc, setBcc] = useState("")
  const [showCcBcc, setShowCcBcc] = useState(Boolean(initialRecips.cc))
  const [showMemberPicker, setShowMemberPicker] = useState(false)
  const [showQuoted, setShowQuoted] = useState(initialMode === "forward")
  const [attachments, setAttachments] = useState<OutgoingAttachment[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  const subject =
    mode === "forward"
      ? msg.subject?.toLowerCase().startsWith("fwd:")
        ? msg.subject
        : `Fwd: ${msg.subject}`
      : msg.subject?.toLowerCase().startsWith("re:")
      ? msg.subject
      : `Re: ${msg.subject}`

  const quotedHeader =
    mode === "forward"
      ? `---------- Proslijeđena poruka ----------<br/>Od: ${msg.from}<br/>Datum: ${msg.date}<br/>Naslov: ${msg.subject}<br/>Za: ${msg.to}`
      : `Dana ${formatFullDateTime(msg.date)} korisnik ${msg.from} napisao je:`

  const quotedHtml =
    msg.body?.html ||
    `<pre style="white-space:pre-wrap;font-family:sans-serif;">${(msg.body?.text || msg.snippet || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")}</pre>`

  const senderSignoff = resolveSenderSignoff(user, members, settings?.adminName)
  const initialEditorHtml = buildInitialEditorHtml(signatureHtml, "", senderSignoff.html)

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      try {
        boxRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
      } catch {}
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [msg.id])

  const handleModeChange = (newMode: "reply" | "replyAll" | "forward") => {
    setMode(newMode)
    const r = computeRecipients(newMode)
    setTo(r.to)
    setCc(r.cc)
    if (r.cc) setShowCcBcc(true)
    if (newMode === "forward") setShowQuoted(true)
  }

  const handleFileChange = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const newAttachments: OutgoingAttachment[] = []
    for (const file of Array.from(files)) {
      if (file.size > 18 * 1024 * 1024) {
        setError(`Datoteka "${file.name}" je prevelika (maksimalno 18 MB).`)
        continue
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const result = (reader.result as string) || ""
          resolve(result.includes(",") ? result.split(",")[1] : result)
        }
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      newAttachments.push({
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
        contentBase64: base64,
      })
    }
    setAttachments((prev) => [...prev, ...newAttachments])
  }

  const handleSend = async () => {
    if (!to.trim()) {
      setError("Unesite primatelja (Za).")
      return
    }
    setSending(true)
    setError("")
    try {
      const editorHtml = editorRef.current?.innerHTML || ""
      const fullHtml = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6;color:#1e293b;">${editorHtml}<br/><div class="gmail_quote"><div dir="ltr" style="color:#64748b;font-size:12px;margin-bottom:6px;">${quotedHeader}</div><blockquote style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex;">${quotedHtml}</blockquote></div></div>`

      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send",
          mailbox,
          sender: buildClientSenderIdentity(user, members, settings),
          to: to.trim(),
          cc: cc.trim() || undefined,
          bcc: bcc.trim() || undefined,
          subject,
          htmlBody: fullHtml,
          inReplyTo: mode !== "forward" ? msg.messageId || undefined : undefined,
          references:
            mode !== "forward"
              ? [msg.references, msg.messageId].filter(Boolean).join(" ") || undefined
              : undefined,
          threadId: msg.threadId,
          attachments,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri slanju odgovora.")
      toast.success("Odgovor je uspješno poslan!")
      onSent()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  const activeMembersWithEmail = members.filter((m) => m.email && m.email.includes("@"))

  return (
    <div
      ref={boxRef}
      className="rounded-2xl border border-slate-300 bg-white shadow-md mt-4"
      style={{ ["--gm-action-h" as any]: "53px" }}
    >
      {/* Top recipient bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-border rounded-t-2xl">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <select
            value={mode}
            onChange={(e) => handleModeChange(e.target.value as any)}
            className="text-xs font-semibold bg-white border border-border rounded-lg px-2.5 py-1.5 text-slate-700 outline-none"
          >
            <option value="reply">Odgovori</option>
            <option value="replyAll">Odgovori svima</option>
            <option value="forward">Proslijedi</option>
          </select>

          <span className="text-xs font-semibold text-muted-foreground">Za:</span>
          <input
            type="text"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="Unesite primatelja..."
            className="flex-1 text-sm bg-transparent outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMemberPicker((v) => !v)}
            className="text-[11px] font-medium text-primary hover:underline flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-200/60"
          >
            <Users className="h-3 w-3" /> Članovi
          </button>
          {!showCcBcc && (
            <button
              type="button"
              onClick={() => setShowCcBcc(true)}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              CC / BCC
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onPopOut({
                mode,
                to,
                cc,
                bcc,
                subject,
                bodyHtml: editorRef.current?.innerHTML || initialEditorHtml,
                quotedHtml,
                quotedHeader,
                inReplyTo: msg.messageId,
                references: [msg.references, msg.messageId].filter(Boolean).join(" "),
                threadId: msg.threadId,
              })
            }
            className="p-1 text-muted-foreground hover:text-foreground"
            title="Otvori u većem prozoru"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showMemberPicker && (
        <div className="px-4 py-2 bg-slate-50 border-b border-border max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
          {activeMembersWithEmail.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                const cur = to
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
                if (!cur.includes(m.email)) setTo([...cur, m.email].join(", "))
              }}
              className="text-[11px] bg-white hover:bg-primary/10 border border-border rounded-full px-2.5 py-0.5"
            >
              {m.name} &lt;{m.email}&gt;
            </button>
          ))}
        </div>
      )}

      {showCcBcc && (
        <div className="divide-y divide-border border-b border-border bg-white">
          <div className="flex items-center px-4 py-1.5 gap-2">
            <span className="text-xs font-semibold text-muted-foreground w-10">CC:</span>
            <input
              type="text"
              value={cc}
              onChange={(e) => setCc(e.target.value)}
              placeholder="Kopija (CC)"
              className="flex-1 text-sm bg-transparent outline-none"
            />
          </div>
          <div className="flex items-center px-4 py-1.5 gap-2">
            <span className="text-xs font-semibold text-muted-foreground w-10">BCC:</span>
            <input
              type="text"
              value={bcc}
              onChange={(e) => setBcc(e.target.value)}
              placeholder="Skrivena kopija (BCC)"
              className="flex-1 text-sm bg-transparent outline-none"
            />
          </div>
        </div>
      )}

      {/* Rich HTML Editor with Gmail signature */}
      <GmailRichEditor
        editorRef={editorRef}
        initialHtml={initialEditorHtml}
        minHeight="170px"
        autoFocusStart={true}
        focusTrigger={`${msg.id}-${mode}`}
      />

      {/* Collapsible quoted original message ("...") */}
      <div className="px-4 py-2 bg-white border-t border-border/50">
        <button
          type="button"
          onClick={() => setShowQuoted((v) => !v)}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 hover:bg-slate-200 px-2 py-0.5 text-xs text-slate-600"
          title={showQuoted ? "Sakrij citirani sadržaj" : "Prikaži citirani sadržaj"}
        >
          <MoreHorizontal className="h-3.5 w-3.5" />
        </button>

        {showQuoted && (
          <div className="mt-2 pl-3 border-l-2 border-slate-300 text-xs text-slate-600 max-h-60 overflow-y-auto">
            <div className="mb-1.5 text-slate-500" dangerouslySetInnerHTML={{ __html: quotedHeader }} />
            <div dangerouslySetInnerHTML={{ __html: quotedHtml }} />
          </div>
        )}
      </div>

      {/* Attachments */}
      {attachments.length > 0 && (
        <div className="px-4 py-2 bg-slate-50 border-t border-border flex flex-wrap gap-2">
          {attachments.map((att, idx) => (
            <div
              key={`${att.filename}-${idx}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1 text-xs"
            >
              <Paperclip className="h-3 w-3 text-muted-foreground" />
              <span className="truncate max-w-[180px] font-medium">{att.filename}</span>
              <span className="text-[10px] text-muted-foreground">({formatBytes(att.size)})</span>
              <button
                type="button"
                onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                className="text-muted-foreground hover:text-destructive ml-1"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="px-4 py-2 text-xs text-destructive bg-destructive/10 flex items-center gap-1.5">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Action bar – sticky at the bottom of the scrolling message view */}
      <div className="sticky bottom-0 z-20 w-full h-[53px] flex items-center justify-between px-4 bg-white dark:bg-zinc-900 border-t border-border rounded-b-2xl shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={handleSend}
            disabled={sending}
            size="sm"
            className="gap-2 rounded-full px-5 bg-[#0b57d0] hover:bg-[#0842a0] text-white font-semibold"
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {sending ? "Slanje..." : "Pošalji"}
          </Button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFileChange(e.target.files)
              e.target.value = ""
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="gap-1.5 text-xs rounded-full"
          >
            <Paperclip className="h-3.5 w-3.5" /> Priloži datoteku
          </Button>

          <GmailTemplatePicker
            mailbox={mailbox}
            templates={templates}
            loading={templatesLoading}
            onRefresh={onRefreshTemplates}
            onSelectTemplate={(tpl) => {
              insertTemplateIntoEditor(editorRef.current, tpl)
            }}
            getCurrentEditorHtml={() => extractEditorBodyWithoutSignature(editorRef.current)}
            defaultNewTemplateName={msg.subject ? `Odgovor: ${msg.subject}` : ""}
          />
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={onClose}
          className="text-muted-foreground hover:text-destructive"
          title="Odbaci odgovor"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}

function MessageDetail({
  messageId,
  mailbox,
  currentFolder,
  canSend,
  signatureHtml,
  templates,
  templatesLoading,
  onRefreshTemplates,
  onBack,
  onPopOutCompose,
  onActionDone,
}: {
  messageId: string
  mailbox: string
  currentFolder: string
  canSend: boolean
  signatureHtml: string
  templates: GmailTemplate[]
  templatesLoading: boolean
  onRefreshTemplates: () => void
  onBack: () => void
  onPopOutCompose: (data: ComposeInitialData) => void
  onActionDone: () => void
}) {
  const { user } = useAuth()
  const { members } = useMembers()
  const router = useRouter()
  const [msg, setMsg] = useState<EmailMessage | null>(null)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const [replyMode, setReplyMode] = useState<"reply" | "replyAll" | "forward" | null>(null)
  const [inquirySaving, setInquirySaving] = useState(false)
  const [openInquiry, setOpenInquiry] = useState<ResearchInquiry | null>(null)
  const [linkModalState, setLinkModalState] = useState<{
    open: boolean
    loading: boolean
    matchingOpen: InquiryLinkCandidate[]
    matchingClosed: InquiryLinkCandidate[]
    otherOpen: InquiryLinkCandidate[]
    selectedInquiryId: number | null
  }>({
    open: false,
    loading: false,
    matchingOpen: [],
    matchingClosed: [],
    otherOpen: [],
    selectedInquiryId: null,
  })
  const replyContainerRef = useRef<HTMLDivElement | null>(null)

  const dispatchMoveOrAttach = async (attachToInquiryId?: number) => {
    if (!msg || inquirySaving) return
    setInquirySaving(true)
    try {
      const res = await fetch("/api/projects/inquiries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(user
            ? {
                "x-user-id": String(user.id ?? ""),
                "x-user-role": String(user.role ?? ""),
                "x-user-email": String(user.email ?? ""),
              }
            : {}),
        },
        body: JSON.stringify({
          action: "from-gmail",
          gmailMessageId: msg.id,
          mailbox,
          attachToInquiryId: attachToInquiryId || undefined,
          created_by: user?.name || "Administrator",
          actor: user ? { id: user.id, name: user.name, role: user.role, email: user.email } : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || "Greška pri prebacivanju poruke u istraživanje.")
        return
      }
      if (data.inquiry) {
        setLinkModalState((prev) => ({ ...prev, open: false }))
        setMsg((prev) =>
          prev
            ? {
                ...prev,
                inquiryInfo: {
                  id: data.inquiry.id,
                  status: data.inquiry.status,
                  subject: data.inquiry.subject,
                  assigned_to_name: data.inquiry.assigned_to_name,
                  isSupplement: Boolean(data.attached),
                  sourceCount: Array.isArray(data.inquiry.source_messages)
                    ? data.inquiry.source_messages.length
                    : 1,
                },
              }
            : prev
        )
        if (data.attached) {
          toast.success(
            `E-mail je pridružen predmetu #${data.inquiry.id}${
              data.addedAttachmentsCount > 0 ? ` (+${data.addedAttachmentsCount} privitaka)` : ""
            }.`
          )
        }
        const inqPerms = getInquiryPermissions(user)
        const caseCaps = getInquiryCaseCapabilities(data.inquiry, user)
        if (inqPerms.canViewAny && caseCaps.canView) {
          const params = new URLSearchParams({
            inquiryId: String(data.inquiry.id),
            from: "gmail",
          })
          if (data.attached) {
            params.set("attached", "1")
            if (data.attachedMessageId) {
              params.set("msgId", String(data.attachedMessageId))
            }
          } else if (!data.alreadyExisted) {
            params.set("created", "1")
          }
          router.push(`/research?${params.toString()}`)
          return
        }
        setOpenInquiry(data.inquiry)
        onActionDone()
      }
    } catch (e: any) {
      toast.error(e.message || "Greška pri prebacivanju u istraživanje.")
    } finally {
      setInquirySaving(false)
    }
  }

  const openLinkPickerModal = async (forceOpenPicker: boolean) => {
    if (!msg || inquirySaving) return
    const senderEmail = extractEmailAddress(msg.replyTo || msg.from)
    const senderName = formatSender(msg.replyTo || msg.from)

    setLinkModalState({
      open: forceOpenPicker,
      loading: true,
      matchingOpen: [],
      matchingClosed: [],
      otherOpen: [],
      selectedInquiryId: null,
    })

    try {
      const params = new URLSearchParams({
        action: "match-candidates",
        email: senderEmail,
        threadId: msg.threadId || "",
        name: senderName,
      })
      const res = await fetch(`/api/projects/inquiries?${params.toString()}`, {
        cache: "no-store",
        headers: user
          ? {
              "x-user-id": String(user.id ?? ""),
              "x-user-role": String(user.role ?? ""),
              "x-user-email": String(user.email ?? ""),
            }
          : {},
      })
      if (res.ok) {
        const data = await res.json()
        const matchingOpen: InquiryLinkCandidate[] = data.matchingOpen || []
        const matchingClosed: InquiryLinkCandidate[] = data.matchingClosed || []
        const otherOpen: InquiryLinkCandidate[] = data.otherOpen || []

        if (forceOpenPicker || matchingOpen.length > 0 || matchingClosed.length > 0) {
          setLinkModalState({
            open: true,
            loading: false,
            matchingOpen,
            matchingClosed,
            otherOpen,
            selectedInquiryId: matchingOpen[0]?.id ?? null,
          })
          return
        }
      }
    } catch {}

    setLinkModalState((prev) => ({ ...prev, open: false, loading: false }))
    if (!forceOpenPicker) {
      await dispatchMoveOrAttach()
    }
  }

  const handleMoveToInquiry = async () => {
    if (!msg || inquirySaving) return
    if (msg.inquiryInfo) {
      await dispatchMoveOrAttach()
      return
    }
    await openLinkPickerModal(false)
  }

  const refreshOpenInquiry = async (inquiryId: number) => {
    try {
      const res = await fetch("/api/projects/inquiries", {
        cache: "no-store",
        headers: user
          ? {
              "x-user-id": String(user.id ?? ""),
              "x-user-role": String(user.role ?? ""),
              "x-user-email": String(user.email ?? ""),
            }
          : {},
      })
      if (res.ok) {
        const data = await res.json()
        const list: ResearchInquiry[] = Array.isArray(data) ? data : (data.inquiries || [])
        const found = list.find((i) => i.id === inquiryId) || null
        setOpenInquiry(found)
        if (found) {
          setMsg((prev) =>
            prev
              ? {
                  ...prev,
                  inquiryInfo: {
                    id: found.id,
                    status: found.status,
                    subject: found.subject,
                    assigned_to_name: found.assigned_to_name,
                  },
                }
              : prev
          )
        } else {
          setMsg((prev) => (prev ? { ...prev, inquiryInfo: null } : prev))
        }
        onActionDone()
      }
    } catch {}
  }

  useEffect(() => {
    setLoading(true)
    setReplyMode(null)
    fetch(
      `/api/gmail?action=message&mailbox=${encodeURIComponent(mailbox)}&messageId=${encodeURIComponent(
        messageId
      )}${!canSend ? "&readonly=1" : ""}&readerName=${encodeURIComponent(user?.name || "")}&readerRole=${encodeURIComponent(user?.role || "")}&readerId=${encodeURIComponent(String(user?.id || ""))}&_t=${Date.now()}`,
      { cache: "no-store" }
    )
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok || data.error) {
          // Message no longer exists on Gmail (deleted externally)
          onActionDone()
          onBack()
          return
        }
        setMsg(data)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [messageId, mailbox, canSend])

  const openInlineReply = (mode: "reply" | "replyAll" | "forward") => {
    setReplyMode(mode)
    setTimeout(() => {
      replyContainerRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
    }, 100)
  }

  const performMessageAction = async (action: string, closeAfter = true) => {
    if (!canSend) return
    setActionLoading(true)
    try {
      const res = await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, mailbox, messageId }),
      })
      if (res.ok && action === "markUnread") {
        adjustGmailUnreadCount(1)
      } else if (res.ok && action === "markRead") {
        adjustGmailUnreadCount(-1)
      }
      if (action === "star" && msg) {
        setMsg({ ...msg, starred: true })
      } else if (action === "unstar" && msg) {
        setMsg({ ...msg, starred: false })
      }
      if (closeAfter) {
        onActionDone()
        onBack()
      }
    } finally {
      setActionLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!msg) return null

  const attachments = msg.attachments ?? []
  // Image attachments that should also be shown as visual previews if not already embedded via cid:
  const imageAttachments = attachments.filter((a) =>
    a.mimeType?.toLowerCase().startsWith("image/")
  )

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden bg-white">
      {/* Top Action Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 px-4 md:px-6 py-2.5 border-b border-border bg-card">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1.5 font-medium">
          <ChevronLeft className="h-4 w-4" /> Natrag na popis
        </Button>

        <div className="flex-1" />

        {!canSend && (
          <Badge variant="outline" className="gap-1 text-amber-700 border-amber-300 bg-amber-50">
            <Eye className="h-3 w-3" /> Samo čitanje
          </Badge>
        )}

        {canSend && (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={actionLoading}
              onClick={() => performMessageAction(msg.starred ? "unstar" : "star", false)}
              className="gap-1.5"
              title={msg.starred ? "Ukloni zvjezdicu" : "Označi zvjezdicom"}
            >
              <Star
                className={`h-4 w-4 ${
                  msg.starred ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
                }`}
              />
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => openInlineReply("reply")}
              className="gap-1.5"
            >
              <Reply className="h-4 w-4" /> Odgovori
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => openInlineReply("replyAll")}
              className="gap-1.5"
            >
              <ReplyAll className="h-4 w-4" /> Odgovori svima
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => openInlineReply("forward")}
              className="gap-1.5"
            >
              <Forward className="h-4 w-4" /> Proslijedi
            </Button>

            <Button
              variant={msg.inquiryInfo ? "secondary" : "default"}
              size="sm"
              disabled={inquirySaving}
              onClick={handleMoveToInquiry}
              className={
                msg.inquiryInfo
                  ? "gap-1.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 border border-indigo-200 font-semibold"
                  : "gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-2xs"
              }
              title={
                msg.inquiryInfo
                  ? "Otvori povezani predmet u modulu Istraživanja"
                  : "Prebaci e-mail u Istraživanja (automatski provjerava ima li pošiljatelj već otvoreni predmet)"
              }
            >
              {inquirySaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {msg.inquiryInfo
                ? `U istraživanju (#${msg.inquiryInfo.id}${
                    msg.inquiryInfo.assigned_to_name ? ` • ${msg.inquiryInfo.assigned_to_name}` : " • Nedodijeljeno"
                  }${msg.inquiryInfo.sourceCount && msg.inquiryInfo.sourceCount > 1 ? ` • ${msg.inquiryInfo.sourceCount} maila` : ""})`
                : "U istraživanje"}
            </Button>

            {!msg.inquiryInfo && (
              <Button
                variant="outline"
                size="sm"
                disabled={inquirySaving}
                onClick={() => openLinkPickerModal(true)}
                className="gap-1.5 border-indigo-300 bg-indigo-50/60 text-indigo-900 hover:bg-indigo-100 font-semibold"
                title="Pridruži ovaj e-mail postojećem otvorenom istraživačkom predmetu (čak i s druge e-mail adrese)"
              >
                <GitMerge className="h-3.5 w-3.5 text-indigo-700" />
                Pridruži predmetu
              </Button>
            )}

            <Button
              variant="ghost"
              size="sm"
              disabled={actionLoading}
              onClick={() => performMessageAction("markUnread", true)}
              className="gap-1.5"
            >
              <MailOpen className="h-4 w-4" /> Nepročitano
            </Button>

            {currentFolder === "TRASH" ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={actionLoading}
                onClick={() => performMessageAction("untrash", true)}
                className="gap-1.5 text-emerald-700 hover:text-emerald-800"
              >
                <RotateCcw className="h-4 w-4" /> Vrati iz smeća
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={actionLoading}
                onClick={() => performMessageAction("trash", true)}
                className="gap-1.5 text-destructive hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" /> U smeće
              </Button>
            )}
          </>
        )}
      </div>

      {/* Expanded Gmail-like Message View */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-5 space-y-5 w-full">
        {/* Subject Header */}
        <div className="flex items-start justify-between gap-4">
          <h1 className="text-xl md:text-2xl font-normal text-slate-900 leading-snug">
            {msg.subject || "(bez naslova)"}
          </h1>
          <Badge variant="secondary" className="shrink-0 text-[11px] font-normal">
            {currentFolder}
          </Badge>
        </div>

        {/* Sender Avatar + Metadata Row (Gmail style) */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-border/70">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 rounded-full bg-[#1B2B36] text-[#CEA369] flex items-center justify-center font-bold text-sm shrink-0">
              {getInitials(msg.from)}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-bold text-sm text-slate-900">{formatSender(msg.from)}</span>
                <span className="text-xs text-muted-foreground truncate">
                  &lt;{extractEmailAddress(msg.from)}&gt;
                </span>
              </div>
              <div className="text-xs text-muted-foreground space-x-3">
                <span>
                  <strong className="font-medium text-slate-700">Za:</strong> {msg.to}
                </span>
                {msg.sentBy && (
                  <span className="inline-block mt-1">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getRoleBadgeColor(
                        msg.sentBy.userRole,
                        msg.sentBy.userColor
                      )}`}
                    >
                      <span className="w-2 h-2 rounded-full bg-current" />
                      {msg.sentBy.actionType === "inquiry_assign"
                        ? "Proslijedio istraživaču"
                        : msg.sentBy.actionType === "reply"
                        ? "Na mail odgovorio/la"
                        : "Mail poslao/la"}
                      : <strong>{msg.sentBy.userName}</strong> ({msg.sentBy.userRole || "korisnik"})
                    </span>
                  </span>
                )}
                {msg.inquiryInfo && (
                  <span className="inline-block mt-1">
                    <button
                      type="button"
                      onClick={handleMoveToInquiry}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3 text-indigo-600" />
                      Upit u istraživanju #{msg.inquiryInfo.id}
                      {msg.inquiryInfo.assigned_to_name ? (
                        <span>
                          • Istraživač: <strong>{msg.inquiryInfo.assigned_to_name}</strong>
                        </span>
                      ) : (
                        <span>• Još nije dodijeljeno</span>
                      )}
                    </button>
                  </span>
                )}
                {!msg.sentBy && (!msg.threadSenders || msg.threadSenders.length === 0) && currentFolder !== "SENT" && ((msg.readBy && msg.readBy.length > 0) || (msg.threadReaders && msg.threadReaders.length > 0)) && (
                  <span className="inline-block mt-1">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-amber-50 text-amber-800 border-amber-300">
                      <Eye className="w-3 h-3 text-amber-600" />
                      Pročitao/la (bez odgovora):{" "}
                      <strong>
                        {((msg.readBy && msg.readBy.length > 0 ? msg.readBy : msg.threadReaders) || [])
                          .map((r) => `${r.userName} (${r.userRole || "korisnik"})`)
                          .join(", ")}
                      </strong>
                    </span>
                  </span>
                )}
                {msg.cc && (
                  <span>
                    <strong className="font-medium text-slate-700">CC:</strong> {msg.cc}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-xs text-slate-600">
            <span>{formatFullDateTime(msg.date)}</span>
            {canSend && (
              <button
                type="button"
                onClick={() => openInlineReply("reply")}
                className="p-1.5 rounded-full hover:bg-slate-100 text-slate-600"
                title="Odgovori"
              >
                <Reply className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Main Email Body (Wide view + full HTML/Image support) */}
        <div className="w-full min-h-[140px]">
          {msg.body?.html ? (
            <EmailHtmlFrame html={msg.body.html} />
          ) : (
            <pre className="text-sm whitespace-pre-wrap font-sans leading-relaxed text-slate-800">
              {msg.body?.text || msg.snippet}
            </pre>
          )}
        </div>

        {/* Visual Image Previews for Attached Images */}
        {imageAttachments.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-border/60">
            <p className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <ImageIcon className="h-4 w-4 text-primary" />
              Slike u poruci ({imageAttachments.length})
            </p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {imageAttachments.map((imgAtt) => {
                const inlineUrl =
                  imgAtt.inlineDataUrl ||
                  `/api/gmail?action=attachment&mailbox=${encodeURIComponent(
                    mailbox
                  )}&messageId=${encodeURIComponent(msg.id)}&attachmentId=${encodeURIComponent(
                    imgAtt.attachmentId
                  )}&filename=${encodeURIComponent(imgAtt.filename)}&mimeType=${encodeURIComponent(
                    imgAtt.mimeType
                  )}&inline=1`

                const downloadUrl =
                  imgAtt.inlineDataUrl ||
                  `/api/gmail?action=attachment&mailbox=${encodeURIComponent(
                    mailbox
                  )}&messageId=${encodeURIComponent(msg.id)}&attachmentId=${encodeURIComponent(
                    imgAtt.attachmentId
                  )}&filename=${encodeURIComponent(imgAtt.filename)}&mimeType=${encodeURIComponent(
                    imgAtt.mimeType
                  )}`

                return (
                  <div
                    key={imgAtt.attachmentId}
                    className="rounded-xl border border-border overflow-hidden bg-slate-50 flex flex-col shadow-2xs"
                  >
                    <a
                      href={inlineUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block bg-white p-2 flex items-center justify-center max-h-64 overflow-hidden"
                    >
                      <img
                        src={inlineUrl}
                        alt={imgAtt.filename}
                        className="max-h-60 w-auto object-contain rounded"
                      />
                    </a>
                    <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border-t border-border text-xs">
                      <div className="min-w-0 pr-2">
                        <p className="font-medium text-slate-800 truncate">{imgAtt.filename}</p>
                        <p className="text-[10px] text-muted-foreground">{formatBytes(imgAtt.size)}</p>
                      </div>
                      <a
                        href={downloadUrl}
                        download={imgAtt.filename}
                        className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-700 shrink-0"
                        title="Preuzmi sliku"
                      >
                        <Download className="h-4 w-4" />
                      </a>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* All Attachments Download Strip */}
        {attachments.length > 0 && (
          <div className="rounded-xl border border-border bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Paperclip className="h-3.5 w-3.5 text-primary" />
              <span>Svi privitci ({attachments.length})</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => {
                const downloadUrl =
                  att.inlineDataUrl ||
                  `/api/gmail?action=attachment&mailbox=${encodeURIComponent(
                    mailbox
                  )}&messageId=${encodeURIComponent(msg.id)}&attachmentId=${encodeURIComponent(
                    att.attachmentId
                  )}&filename=${encodeURIComponent(att.filename)}&mimeType=${encodeURIComponent(
                    att.mimeType
                  )}`

                return (
                  <a
                    key={att.attachmentId}
                    href={downloadUrl}
                    download={att.filename}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg border border-border bg-white hover:bg-slate-100 px-3 py-2 text-xs transition-colors shadow-2xs"
                  >
                    <FileText className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate max-w-[220px]">{att.filename}</p>
                      <p className="text-[10px] text-muted-foreground">{formatBytes(att.size)}</p>
                    </div>
                    <Download className="h-3.5 w-3.5 text-muted-foreground ml-1 shrink-0" />
                  </a>
                )
              })}
            </div>
          </div>
        )}

        {/* Inline Reply Editor (rendered inside scrollable view when active) */}
        {canSend && replyMode && (
          <div ref={replyContainerRef} className="pt-4 pb-8">
            <InlineReplyBox
              msg={msg}
              mailbox={mailbox}
              signatureHtml={signatureHtml}
              initialMode={replyMode}
              templates={templates}
              templatesLoading={templatesLoading}
              onRefreshTemplates={onRefreshTemplates}
              onClose={() => setReplyMode(null)}
              onSent={() => {
                setReplyMode(null)
                onActionDone()
              }}
              onPopOut={(data) => {
                setReplyMode(null)
                onPopOutCompose(data)
              }}
            />
          </div>
        )}
      </div>

      {/* Trajno fiksna donja traka za akcije (Odgovori, Odgovori svima, Proslijedi, U istraživanje) */}
      {canSend && !replyMode && (
        <div className="sticky bottom-0 z-20 shrink-0 w-full border-t border-border bg-white dark:bg-zinc-900 px-4 md:px-8 py-3 shadow-md flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              onClick={() => openInlineReply("reply")}
              className="gap-2 rounded-full px-5 border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 shadow-xs transition-all font-medium"
            >
              <Reply className="h-4 w-4" /> Odgovori
            </Button>
            <Button
              variant="outline"
              onClick={() => openInlineReply("replyAll")}
              className="gap-2 rounded-full px-5 border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 shadow-xs transition-all font-medium"
            >
              <ReplyAll className="h-4 w-4" /> Odgovori svima
            </Button>
            <Button
              variant="outline"
              onClick={() => openInlineReply("forward")}
              className="gap-2 rounded-full px-5 border-slate-300 text-slate-700 hover:bg-slate-100 hover:text-slate-900 shadow-xs transition-all font-medium"
            >
              <Forward className="h-4 w-4" /> Proslijedi
            </Button>
            <Button
              variant={msg.inquiryInfo ? "secondary" : "default"}
              disabled={inquirySaving}
              onClick={handleMoveToInquiry}
              className={
                msg.inquiryInfo
                  ? "gap-2 rounded-full px-5 bg-indigo-100 hover:bg-indigo-200 text-indigo-800 border border-indigo-200 font-semibold"
                  : "gap-2 rounded-full px-5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs"
              }
              title={
                msg.inquiryInfo
                  ? "Otvori povezani predmet u modulu Istraživanja"
                  : "Prebaci e-mail u Istraživanja (automatski provjerava ima li pošiljatelj već otvoreni predmet)"
              }
            >
              {inquirySaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {msg.inquiryInfo
                ? `U istraživanju (#${msg.inquiryInfo.id}${
                    msg.inquiryInfo.sourceCount && msg.inquiryInfo.sourceCount > 1
                      ? ` • ${msg.inquiryInfo.sourceCount} maila`
                      : ""
                  })`
                : "U istraživanje"}
            </Button>
            {!msg.inquiryInfo && (
              <Button
                variant="outline"
                disabled={inquirySaving}
                onClick={() => openLinkPickerModal(true)}
                className="gap-2 rounded-full px-4 border-indigo-300 bg-indigo-50/60 text-indigo-900 hover:bg-indigo-100 font-semibold shadow-xs"
                title="Pridruži ovaj e-mail postojećem otvorenom istraživačkom predmetu"
              >
                <GitMerge className="h-4 w-4 text-indigo-700" />
                Pridruži predmetu
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Modal za grupiranje e-maila u postojeći ili novi predmet */}
      <GmailInquiryLinkModal
        open={linkModalState.open}
        loading={linkModalState.loading}
        saving={inquirySaving}
        emailSubject={msg.subject || "Rodoslovni upit"}
        senderName={formatSender(msg.replyTo || msg.from)}
        senderEmail={extractEmailAddress(msg.replyTo || msg.from)}
        matchingOpen={linkModalState.matchingOpen}
        matchingClosed={linkModalState.matchingClosed}
        otherOpen={linkModalState.otherOpen}
        selectedInquiryId={linkModalState.selectedInquiryId}
        onSelectInquiryId={(inqId) =>
          setLinkModalState((prev) => ({ ...prev, selectedInquiryId: inqId }))
        }
        onAttachToExisting={(inqId) => dispatchMoveOrAttach(inqId)}
        onCreateNew={() => dispatchMoveOrAttach()}
        onClose={() => setLinkModalState((prev) => ({ ...prev, open: false }))}
      />

      {/* Modal za upravljanje upitom/istraživanjem izravno iz Gmaila */}
      {openInquiry && (
        <InquiryDetailModal
          inquiry={openInquiry}
          members={members}
          canEdit={Boolean(canSend || getInquiryCaseCapabilities(openInquiry, user).canEdit)}
          inqPerms={getInquiryPermissions(user)}
          onClose={() => setOpenInquiry(null)}
          onRefresh={() => refreshOpenInquiry(openInquiry.id)}
        />
      )}
    </div>
  )
}

export function GmailContent() {
  const { user } = useAuth()
  const { settings } = useSettings()
  const router = useRouter()

  // Role check:
  // - Admin or user with accessRights.gmail.edit === true can send, reply, forward, and modify emails
  // - User with accessRights.gmail.view === true (and edit === false) has read-only access
  const canSend = user?.role === "admin" || user?.accessRights?.gmail?.edit === true

  const [mailbox, setMailbox] = useState(settings.gmailMailbox || "")
  const [signatureHtml, setSignatureHtml] = useState("")
  const [statusInfo, setStatusInfo] = useState<{
    connected: boolean
    emailAddress?: string
    unreadInboxCount?: number
  }>({ connected: false })

  const [folder, setFolder] = useState("INBOX")
  const [search, setSearch] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [messages, setMessages] = useState<EmailMessage[]>([])
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [composeOpen, setComposeOpen] = useState(false)
  const [composeInitial, setComposeInitial] = useState<ComposeInitialData | undefined>()
  const [templates, setTemplates] = useState<GmailTemplate[]>([])
  const [templatesLoading, setTemplatesLoading] = useState(false)

  useEffect(() => {
    if (settings.gmailMailbox) {
      setMailbox(settings.gmailMailbox)
    }
  }, [settings.gmailMailbox])

  const fetchTemplates = useCallback(async () => {
    if (!canSend) return
    setTemplatesLoading(true)
    try {
      const params = new URLSearchParams({
        action: "templates",
        _t: String(Date.now()),
      })
      if (mailbox) params.set("mailbox", mailbox)
      const res = await fetch(`/api/gmail?${params.toString()}`, { cache: "no-store" })
      const data = await res.json()
      if (res.ok && Array.isArray(data.templates)) {
        setTemplates(data.templates)
      }
    } catch {
      // Non-fatal background fetch
    } finally {
      setTemplatesLoading(false)
    }
  }, [canSend, mailbox])

  useEffect(() => {
    if (canSend) {
      fetchTemplates()
    }
  }, [canSend, fetchTemplates])

  const [triageOpen, setTriageOpen] = useState(false)
  const [triageLoading, setTriageLoading] = useState(false)
  const [triageMap, setTriageMap] = useState<Record<string, GmailTriageResult>>({})
  const [triageStats, setTriageStats] = useState<{
    usedAiCalls: number
    cachedCount: number
    deterministicCount: number
    remainingOps?: number
    dailyLimit?: number
  } | null>(null)

  const runAiTriage = async (forceRefresh = false) => {
    if (!messages || messages.length === 0) {
      toast.info("Nema učitanih poruka za trijažu.")
      return
    }
    setTriageOpen(true)
    setTriageLoading(true)
    try {
      const targetMsgs = messages.slice(0, 25).map((m) => ({
        id: m.id,
        threadId: m.threadId,
        from: m.from,
        subject: m.subject,
        snippet: m.snippet,
        date: m.date,
      }))
      const res = await fetch("/api/ai/gmail-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: targetMsgs, forceRefresh }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri AI trijaži.")
      setTriageMap((prev) => ({ ...prev, ...(data.results || {}) }))
      setTriageStats({
        usedAiCalls: Number(data.usedAiCalls || 0),
        cachedCount: Number(data.cachedCount || 0),
        deterministicCount: Number(data.deterministicCount || 0),
        remainingOps: data.quota?.remainingForPriority,
        dailyLimit: data.quota?.dailyLimit,
      })
    } catch (e: any) {
      toast.error(e?.message || "AI trijaža nije uspjela.")
    } finally {
      setTriageLoading(false)
    }
  }

  const sortMessagesUnreadFirst = (list: EmailMessage[]): EmailMessage[] => {
    return [...list].sort((a, b) => {
      if (a.unread !== b.unread) {
        return a.unread ? -1 : 1
      }
      return (b.internalDate || 0) - (a.internalDate || 0)
    })
  }

  const fetchMessages = useCallback(
    async (pageTokenToLoad?: string, silent = false) => {
      if (pageTokenToLoad) {
        setLoadingMore(true)
      } else if (!silent) {
        setLoading(true)
        setError("")
        setSelectedId(null)
      }

      try {
        const params = new URLSearchParams({
          action: "list",
          folder,
          _t: String(Date.now()),
        })
        if (mailbox) params.set("mailbox", mailbox)
        if (search) params.set("q", search)
        if (pageTokenToLoad) params.set("pageToken", pageTokenToLoad)

        const res = await fetch(`/api/gmail?${params.toString()}`, {
          cache: "no-store",
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || "Greška pri dohvaćanju poruka.")

        if (data.mailbox && !mailbox) {
          setMailbox(data.mailbox)
        }
        if (typeof data.signature === "string" && data.signature) {
          setSignatureHtml(data.signature)
        }

        const nextUnreadCount = data.unreadInboxCount ?? 0
        publishGmailUnreadCount(nextUnreadCount)
        setStatusInfo({
          connected: true,
          emailAddress: data.mailbox || mailbox,
          unreadInboxCount: nextUnreadCount,
        })

        setNextPageToken(data.nextPageToken)
        if (pageTokenToLoad) {
          setMessages((prev) => sortMessagesUnreadFirst([...prev, ...(data.messages ?? [])]))
        } else {
          setMessages(sortMessagesUnreadFirst(data.messages ?? []))
        }
      } catch (e: any) {
        if (!silent) {
          setError(e.message)
          setStatusInfo((prev) => ({ ...prev, connected: false }))
        }
      } finally {
        if (!silent) {
          setLoading(false)
        }
        setLoadingMore(false)
      }
    },
    [mailbox, folder, search]
  )

  useEffect(() => {
    fetchMessages()
  }, [fetchMessages])

  // Auto-sync with Gmail when user returns to browser tab or every 25 seconds
  useEffect(() => {
    const handleFocusOrVisible = () => {
      if (document.visibilityState === "visible" && !selectedId) {
        fetchMessages(undefined, true)
      }
    }

    window.addEventListener("focus", handleFocusOrVisible)
    document.addEventListener("visibilitychange", handleFocusOrVisible)

    const interval = setInterval(() => {
      if (document.visibilityState === "visible" && !selectedId) {
        fetchMessages(undefined, true)
      }
    }, 25000)

    return () => {
      window.removeEventListener("focus", handleFocusOrVisible)
      document.removeEventListener("visibilitychange", handleFocusOrVisible)
      clearInterval(interval)
    }
  }, [fetchMessages, selectedId])

  const toggleStar = async (e: React.MouseEvent, msg: EmailMessage) => {
    e.stopPropagation()
    if (!canSend) return
    const nextStarred = !msg.starred
    setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, starred: nextStarred } : m)))

    try {
      await fetch("/api/gmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: nextStarred ? "star" : "unstar",
          mailbox,
          messageId: msg.id,
        }),
      })
    } catch {}
  }

  const unreadMessages = messages.filter((m) => m.unread)
  const readMessages = messages.filter((m) => !m.unread)
  const unreadCount = statusInfo.unreadInboxCount ?? unreadMessages.length

  const renderMessageRow = (msg: EmailMessage) => (
    <div
      key={msg.id}
      onClick={() => {
        if (canSend) {
          if (msg.unread) {
            adjustGmailUnreadCount(-1)
          }
          setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, unread: false } : m)))
        }
        setSelectedId(msg.id)
      }}
      className={`w-full flex items-center gap-3 px-4 md:px-6 py-2.5 text-left hover:shadow-xs hover:bg-slate-100/80 transition-all cursor-pointer ${
        msg.unread ? "bg-[#f2f6fc] font-semibold" : "bg-white"
      }`}
    >
      {/* Star button */}
      <button
        type="button"
        onClick={(e) => toggleStar(e, msg)}
        disabled={!canSend}
        className={`text-muted-foreground transition-colors shrink-0 p-0.5 ${
          canSend ? "hover:text-amber-400" : "cursor-default opacity-60"
        }`}
        title={msg.starred ? "Ukloni zvjezdicu" : "Označi zvjezdicom"}
      >
        <Star className={`h-4 w-4 ${msg.starred ? "fill-amber-400 text-amber-400" : ""}`} />
      </button>

      {/* Unread dot */}
      <div className="w-2 shrink-0">
        {msg.unread && <div className="h-2 w-2 rounded-full bg-[#0b57d0]" />}
      </div>

      {/* Sender / Recipient */}
      <span
        className={`w-44 md:w-56 shrink-0 text-sm truncate ${
          msg.unread ? "font-bold text-slate-900" : "text-slate-700"
        }`}
      >
        {folder === "SENT" ? `Za: ${formatSender(msg.to)}` : formatSender(msg.from)}
      </span>

      {/* Subject + snippet (expanded full width) */}
      <div className="flex-1 min-w-0 flex items-baseline gap-2">
        {msg.inquiryInfo && (() => {
          const canOpenResearch = getInquiryPermissions(user).canViewAny
          const badgeTitle = canOpenResearch
            ? `Kliknite za otvaranje predmeta #${msg.inquiryInfo.id} u modulu Istraživanja (${
                msg.inquiryInfo.assigned_to_name
                  ? `Dodijeljeno: ${msg.inquiryInfo.assigned_to_name}`
                  : "Zaprimljeno / Nedodijeljeno"
              })`
            : `U istraživanju #${msg.inquiryInfo.id}: ${
                msg.inquiryInfo.assigned_to_name
                  ? `Dodijeljeno: ${msg.inquiryInfo.assigned_to_name}`
                  : "Zaprimljeno / Nedodijeljeno"
              }`
          return canOpenResearch ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                router.push(`/research?inquiryId=${msg.inquiryInfo!.id}&from=gmail`)
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100 hover:border-indigo-400 cursor-pointer transition-colors shrink-0"
              title={badgeTitle}
            >
              <Sparkles className="h-3 w-3 text-indigo-600" />
              Istraživanje #{msg.inquiryInfo.id}
              {msg.inquiryInfo.assigned_to_name
                ? ` (${msg.inquiryInfo.assigned_to_name.split(" ")[0]})`
                : " (Nedodijeljeno)"}
              {msg.inquiryInfo.sourceCount && msg.inquiryInfo.sourceCount > 1
                ? ` • ${msg.inquiryInfo.sourceCount} maila`
                : ""}
            </button>
          ) : (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border bg-indigo-50 text-indigo-800 border-indigo-300 shrink-0"
              title={badgeTitle}
            >
              <Sparkles className="h-3 w-3 text-indigo-600" />
              Istraživanje #{msg.inquiryInfo.id}
              {msg.inquiryInfo.assigned_to_name
                ? ` (${msg.inquiryInfo.assigned_to_name.split(" ")[0]})`
                : " (Nedodijeljeno)"}
              {msg.inquiryInfo.sourceCount && msg.inquiryInfo.sourceCount > 1
                ? ` • ${msg.inquiryInfo.sourceCount} maila`
                : ""}
            </span>
          )
        })()}
        {msg.sentBy && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${getRoleBadgeColor(
              msg.sentBy.userRole,
              msg.sentBy.userColor
            )}`}
            title={`Poslao/la: ${msg.sentBy.userName} (${msg.sentBy.userRole || "korisnik"}) u ${new Date(msg.sentBy.sentAt).toLocaleTimeString("hr-HR", { hour: "2-digit", minute: "2-digit" })}`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
            {msg.sentBy.actionType === "inquiry_assign"
              ? "Proslijedio istraživaču"
              : msg.sentBy.actionType === "reply"
              ? "Odgovorio"
              : "Poslao"}
            : {msg.sentBy.userName.split(" ")[0]}
          </span>
        )}
        {!msg.sentBy && msg.threadSenders && msg.threadSenders.length > 0 && (
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border shrink-0 ${getRoleBadgeColor(
              msg.threadSenders[msg.threadSenders.length - 1].userRole,
              msg.threadSenders[msg.threadSenders.length - 1].userColor
            )}`}
            title={`U ovom razgovoru sudjelovao: ${msg.threadSenders.map(s => s.userName).join(", ")}`}
          >
            Odgovor: {msg.threadSenders[msg.threadSenders.length - 1].userName.split(" ")[0]}
          </span>
        )}
        {!msg.sentBy && (!msg.threadSenders || msg.threadSenders.length === 0) && folder !== "SENT" && ((msg.readBy && msg.readBy.length > 0) || (msg.threadReaders && msg.threadReaders.length > 0)) && (() => {
          const readers = (msg.readBy && msg.readBy.length > 0 ? msg.readBy : msg.threadReaders) || []
          const lastReader = readers[readers.length - 1]
          if (!lastReader) return null
          return (
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border bg-amber-50 text-amber-800 border-amber-300 shrink-0"
              title={`Pročitao/la (nije odgovoreno niti proslijeđeno): ${readers.map(r => `${r.userName} (${r.userRole || "korisnik"})`).join(", ")}`}
            >
              <Eye className="h-3 w-3 text-amber-600" />
              Pročitao/la: {lastReader.userName.split(" ")[0]} (bez odgovora)
            </span>
          )
        })()}
        {!msg.inquiryInfo && triageMap[msg.id] && triageMap[msg.id].category !== "general_correspondence" && (
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${
              triageMap[msg.id].category === "new_research_inquiry"
                ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                : triageMap[msg.id].category === "membership_payment"
                ? "bg-amber-50 text-amber-800 border-amber-200"
                : triageMap[msg.id].category === "donation_reply"
                ? "bg-purple-50 text-purple-800 border-purple-200"
                : "bg-slate-100 text-slate-500 border-slate-200"
            }`}
            title={triageMap[msg.id].shortSummary}
          >
            <Sparkles className="h-2.5 w-2.5" />
            {triageMap[msg.id].categoryLabel}
          </span>
        )}
        <span
          className={`text-sm truncate shrink-0 max-w-md lg:max-w-xl ${
            msg.unread ? "font-bold text-slate-900" : "text-slate-800"
          }`}
        >
          {msg.subject || "(bez naslova)"}
        </span>
        <span className="text-xs text-slate-500 truncate hidden sm:inline font-normal">
          — {msg.snippet}
        </span>
      </div>

      {/* Attachment indicator */}
      {msg.hasAttachments && <Paperclip className="h-3.5 w-3.5 text-slate-400 shrink-0" />}

      {/* Date */}
      <span
        className={`text-xs shrink-0 ml-2 ${
          msg.unread ? "font-bold text-slate-900" : "text-slate-500"
        }`}
      >
        {formatDate(msg.date)}
      </span>
    </div>
  )

  return (
    <div className="flex h-[calc(100vh-3.5rem)] md:h-screen w-full overflow-hidden bg-white">
      {/* Compact Left Sidebar */}
      <div className="w-52 shrink-0 border-r border-border flex flex-col bg-slate-50/70 p-2.5 gap-2">
        {/* Compose Button (Only if user has send/edit permission) */}
        {canSend ? (
          <Button
            onClick={() => {
              setComposeInitial(undefined)
              setComposeOpen(true)
            }}
            disabled={!statusInfo.connected && !mailbox}
            className="w-full gap-2.5 justify-start rounded-2xl py-5 px-4 shadow-xs font-semibold bg-[#c2e7ff] hover:bg-[#b3dffc] text-[#001d35] border-0"
          >
            <PenSquare className="h-4 w-4 text-[#001d35]" /> Nova poruka
          </Button>
        ) : (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900 flex items-center gap-2">
            <Lock className="h-4 w-4 text-amber-600 shrink-0" />
            <div>
              <p className="font-bold leading-tight">Samo čitanje</p>
              <p className="text-[10px] text-amber-700">Nemate ovlasti za slanje</p>
            </div>
          </div>
        )}

        {/* Folders */}
        <nav className="flex flex-col gap-0.5 mt-1">
          {FOLDERS.filter((f) => f.id !== "TRASH" || user?.role === "admin").map((f) => {
            const Icon = f.icon
            const active = folder === f.id
            return (
              <button
                key={f.id}
                onClick={() => {
                  setFolder(f.id)
                  setSelectedId(null)
                }}
                className={`flex items-center gap-3 px-3 py-2 rounded-full text-sm transition-colors ${
                  active
                    ? "bg-[#d3e3fd] text-[#041e49] font-bold"
                    : "text-slate-700 hover:bg-slate-200/60"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1 text-left truncate">{f.label}</span>
                {f.id === "INBOX" && unreadCount > 0 && (
                  <span className="text-xs font-bold text-[#041e49]">{unreadCount}</span>
                )}
              </button>
            )
          })}
        </nav>

        <div className="flex-1" />

        {/* Connection status & mailbox info */}
        <div className="border-t border-border pt-2.5 space-y-2">
          {statusInfo.connected ? (
            <div className="rounded-xl bg-emerald-50/90 border border-emerald-200 px-2.5 py-2 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>Povezano</span>
              </div>
              <p
                className="text-[11px] font-mono text-emerald-700 truncate"
                title={statusInfo.emailAddress || mailbox}
              >
                {statusInfo.emailAddress || mailbox}
              </p>
            </div>
          ) : (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-2.5 py-2 text-[11px] text-amber-800">
              Sandučić nije povezan
            </div>
          )}

          {user?.role === "admin" && (
            <Link
              href="/settings?tab=email-notifications"
              className="flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <Settings className="h-3.5 w-3.5" /> Postavke sandučića
            </Link>
          )}
        </div>
      </div>

      {/* Main Content Area (Expanded Full Width) */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 min-h-0">
        {/* Top Search Bar */}
        <div className="flex items-center gap-3 px-4 md:px-6 py-2.5 border-b border-border bg-slate-50/50">
          <div className="relative flex-1 max-w-2xl">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") setSearch(searchInput)
              }}
              placeholder="Pretraži poštu u sandučiću..."
              className="pl-10 pr-8 h-10 text-sm rounded-full bg-[#eaf1fb] border-0 focus-visible:ring-1 focus-visible:bg-white"
            />
            {searchInput && (
              <button
                onClick={() => {
                  setSearchInput("")
                  setSearch("")
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => runAiTriage(false)}
            disabled={loading || messages.length === 0 || folder === "SENT"}
            className="gap-1.5 rounded-full border-amber-300 bg-amber-50/70 text-[#1B2B36] hover:bg-amber-100/70"
            title="AI razvrstavanje pošte i brzi prijenos rodoslovnih upita u Istraživanja"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#CEA369]" />
            <span className="hidden sm:inline text-xs font-semibold">AI Trijaža</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fetchMessages()}
            disabled={loading}
            className="gap-1.5 rounded-full"
            title="Osvježi sandučić"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline text-xs">Osvježi</span>
          </Button>
        </div>

        {/* Body */}
        {selectedId ? (
          <MessageDetail
            messageId={selectedId}
            mailbox={mailbox}
            currentFolder={folder}
            canSend={canSend}
            signatureHtml={signatureHtml}
            templates={templates}
            templatesLoading={templatesLoading}
            onRefreshTemplates={fetchTemplates}
            onBack={() => setSelectedId(null)}
            onPopOutCompose={(data) => {
              setComposeInitial(data)
              setComposeOpen(true)
            }}
            onActionDone={() => fetchMessages()}
          />
        ) : loading ? (
          <div className="flex-1 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center max-w-md mx-auto">
            <AlertCircle className="h-10 w-10 text-destructive opacity-80" />
            <div className="space-y-1.5">
              <p className="font-bold text-base">Povezivanje s Gmail sandučićem nije uspjelo</p>
              <p className="text-xs text-muted-foreground leading-relaxed">{error}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {user?.role === "admin" && (
                <Link href="/settings?tab=email-notifications">
                  <Button variant="default" size="sm" className="gap-2">
                    <Settings className="h-4 w-4" /> Otvori Postavke (E-mail / Gmail)
                  </Button>
                </Link>
              )}
              <Button variant="outline" size="sm" onClick={() => fetchMessages()} className="gap-1.5">
                <RefreshCw className="h-3.5 w-3.5" /> Pokušaj ponovno
              </Button>
            </div>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Inbox className="h-10 w-10 opacity-30" />
            <p className="text-sm">Nema poruka u ovoj mapi</p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-border/70">
            {/* Unread section at the top */}
            {unreadMessages.length > 0 && (
              <>
                <div className="px-4 md:px-6 py-1.5 bg-slate-100/90 text-[11px] font-bold uppercase tracking-wider text-[#0b57d0] flex items-center justify-between">
                  <span>Nepročitane poruke ({unreadMessages.length})</span>
                </div>
                {unreadMessages.map(renderMessageRow)}
              </>
            )}

            {/* Read messages section below */}
            {readMessages.length > 0 && (
              <>
                {unreadMessages.length > 0 && (
                  <div className="px-4 md:px-6 py-1.5 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Pročitane poruke ({readMessages.length})
                  </div>
                )}
                {readMessages.map(renderMessageRow)}
              </>
            )}

            {nextPageToken && (
              <div className="p-4 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fetchMessages(nextPageToken)}
                  disabled={loadingMore}
                  className="gap-2 rounded-full"
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Učitaj više poruka
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compose Dialog (Only if user has send/edit permission) */}
      {canSend && (
        <ComposeDialog
          open={composeOpen}
          onClose={() => setComposeOpen(false)}
          mailbox={statusInfo.emailAddress || mailbox}
          signatureHtml={signatureHtml}
          initial={composeInitial}
          templates={templates}
          templatesLoading={templatesLoading}
          onRefreshTemplates={fetchTemplates}
          onSent={() => fetchMessages()}
        />
      )}

      <GmailAiTriageDialog
        open={triageOpen}
        onOpenChange={setTriageOpen}
        mailbox={statusInfo.emailAddress || mailbox}
        messages={messages.slice(0, 25)}
        triageMap={triageMap}
        loading={triageLoading}
        stats={triageStats}
        onReanalyze={(force) => runAiTriage(force)}
        onInquiryCreated={() => fetchMessages(undefined, true)}
      />
    </div>
  )
}
