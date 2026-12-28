"use client"

import type { ReactNode } from "react"

const LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+)/g

function isSafeHttpUrl(href: string): boolean {
  try {
    const u = new URL(href)
    return u.protocol === "http:" || u.protocol === "https:"
  } catch {
    return false
  }
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let last = 0
  let match: RegExpExecArray | null
  let i = 0
  while ((match = tokenRe.exec(text))) {
    if (match.index > last) nodes.push(...renderLinks(text.slice(last, match.index), `${keyPrefix}-t${i}`))
    const token = match[0]
    if (token.startsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-b${i}`} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>,
      )
    } else {
      nodes.push(
        <code key={`${keyPrefix}-c${i}`} className="rounded bg-black/40 px-1 py-0.5 font-mono text-[0.85em] text-[#ffe9a8]">
          {token.slice(1, -1)}
        </code>,
      )
    }
    last = match.index + token.length
    i++
  }
  if (last < text.length) nodes.push(...renderLinks(text.slice(last), `${keyPrefix}-t${i}`))
  return nodes
}

function renderLinks(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let last = 0
  let match: RegExpExecArray | null
  let i = 0
  LINK_RE.lastIndex = 0
  while ((match = LINK_RE.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index))
    const label = match[1]
    const href = match[2] || match[3]
    if (href && isSafeHttpUrl(href)) {
      nodes.push(
        <a
          key={`${keyPrefix}-a${i}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-[#e0b23a]/70 underline-offset-2 hover:text-[#ffe9a8]"
        >
          {label || href}
        </a>,
      )
    } else {
      nodes.push(match[0])
    }
    last = match.index + match[0].length
    i++
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

/** Safe subset of Markdown for assistant replies: bold, inline code, bullets, http(s) links. */
export function SafeMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const blocks: ReactNode[] = []
  let list: string[] = []
  let key = 0

  const flushList = () => {
    if (!list.length) return
    const items = list
    list = []
    blocks.push(
      <ul key={`ul-${key++}`} className="my-1 list-disc space-y-0.5 pl-5">
        {items.map((item, idx) => (
          <li key={idx}>{renderInline(item, `li-${key}-${idx}`)}</li>
        ))}
      </ul>,
    )
  }

  for (const line of lines) {
    const bullet = line.match(/^\s*[-*]\s+(.*)$/)
    if (bullet) {
      list.push(bullet[1])
      continue
    }
    flushList()
    if (!line.trim()) {
      blocks.push(<div key={`sp-${key++}`} className="h-2" />)
      continue
    }
    blocks.push(
      <p key={`p-${key++}`} className="whitespace-pre-wrap text-sm leading-relaxed">
        {renderInline(line, `p-${key}`)}
      </p>,
    )
  }
  flushList()
  return <div className="space-y-1">{blocks}</div>
}
