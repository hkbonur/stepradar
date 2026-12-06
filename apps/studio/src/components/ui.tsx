import { CaretRightIcon, CheckIcon, WarningCircleIcon, WarningIcon, type Icon } from '@phosphor-icons/react'
import { Link, type LinkProps } from '@tanstack/react-router'
import React from 'react'
import { cn } from '@/lib/cn'
import { usePageTitle } from '@/lib/use-page-title'

/** The small vocabulary every screen shares (DESIGN.md, Components). */

/** One form is idle, saving, or showing why the save failed; never two of those at once. */
export type FormState = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/** A form whose save says it went through: "Saved" stays until the next edit, so no save is ever silent. */
export type SaveState = FormState | { status: 'saved'; message: string }

/** What a save that went through says, with a check, in field-green-deep: "Saved", or what it kept. */
export function SavedNote(props: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-field-green-deep">
      <CheckIcon aria-hidden size={12} weight="bold" />
      {props.children}
    </span>
  )
}

type ButtonVariant = 'primary' | 'ghost' | 'destructive' | 'outline'

const BUTTON: Record<ButtonVariant, string> = {
  primary: 'border border-accent bg-accent text-paper hover:bg-accent-deep hover:border-accent-deep disabled:hover:bg-accent',
  outline: 'border border-fog bg-paper text-ink hover:bg-paper-warm',
  ghost: 'text-graphite hover:bg-paper-warm hover:text-ink',
  destructive: 'text-signal-red-deep hover:bg-signal-red/10',
}

type ButtonSize = 'sm' | 'md'

/** Shared by Button and LinkButton, so a link that looks like a button is the same size, focus ring and all. */
function buttonClass(variant: ButtonVariant, size: ButtonSize, className: string | undefined): string {
  return cn(
    'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors duration-150 ease-out-quint outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50',
    // A finger needs 44px where a pointer needs 28 or 32.
    { 'h-[30px] px-3 text-[13px]': size === 'md', 'h-[26px] px-2.5 text-xs': size === 'sm' },
    'pointer-coarse:h-11',
    BUTTON[variant],
    className
  )
}

/**
 * While `busy`, the button says so (aria-busy) and ignores clicks, a form's
 * submit included, but is never disabled: a disabled button drops the focus
 * it holds to the page body. It takes a `ref` like the element (React 19 passes
 * it as a prop), so a confirm step can hand focus back to the button that opened it.
 */
export function Button(props: React.ComponentProps<'button'> & { variant?: ButtonVariant; size?: ButtonSize; busy?: boolean }) {
  const { variant = 'outline', size = 'md', busy, className, children, onClick, ...rest } = props
  return (
    <button
      type="button"
      {...rest}
      aria-busy={busy || undefined}
      onClick={(event) => {
        if (busy) {
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
      className={buttonClass(variant, size, className)}
    >
      {busy && <Spinner />}
      {children}
    </button>
  )
}

export function LinkButton(props: LinkProps & { size?: ButtonSize; children: React.ReactNode }) {
  const { size = 'md', children, ...rest } = props
  return (
    <Link {...rest} className={buttonClass('outline', size, undefined)}>
      {children}
    </Link>
  )
}

/**
 * A page outside the studio, styled as a button. It always opens in a new tab,
 * so the operator keeps the studio where they left it; a router Link would try
 * to route the address inside the app.
 */
export function ExternalLinkButton(props: { href: string; children: React.ReactNode }) {
  return (
    <a href={props.href} target="_blank" rel="noreferrer" className={buttonClass('outline', 'md', undefined)}>
      {props.children}
    </a>
  )
}

/** A mailto link, styled as a small outline button: it opens the operator's own mail app, in place, and sends nothing. */
export function MailButton(props: { href: string; children: React.ReactNode }) {
  return (
    <a href={props.href} className={buttonClass('outline', 'sm', undefined)}>
      {props.children}
    </a>
  )
}

/** A small ring in the current text color. Decorative: the words beside it say what is in progress. */
export function Spinner() {
  return <span aria-hidden className="size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" />
}

/**
 * The page's 44px bar (DESIGN.md, Shell): its one title, which names the browser tab too, then what the page offers at
 * the right, its one primary action among them. A hairline under it runs the page's full width.
 */
export function PageHeader(props: {
  title: string
  /** What the browser tab says, where it says more than the title ("Inbox (3)"). */
  tabTitle?: string
  tabs?: React.ReactNode
  /** An item the operator opened, which takes the page on a narrow screen: its way back is the list, so the tabs and actions wait there. */
  itemOpen?: boolean
  children?: React.ReactNode
}) {
  usePageTitle(props.tabTitle ?? props.title)
  return (
    <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-mist px-4 py-1.5 sm:px-5">
      <h1 className="text-metric">{props.title}</h1>
      {filled(props.tabs) && (
        <nav aria-label="Show" className={cn('flex flex-wrap gap-1', { 'hidden lg:flex': props.itemOpen })}>
          {props.tabs}
        </nav>
      )}
      {filled(props.children) && (
        <div className={cn('ml-auto flex flex-wrap items-center gap-2', { 'hidden lg:flex': props.itemOpen })}>{props.children}</div>
      )}
    </header>
  )
}

/** A tab in a page's bar: a small bordered button, the current one on the selection grey; a count beside its name in ash. */
export function tabClass(current: boolean): string {
  return cn(
    'inline-flex h-[26px] items-center gap-1.5 rounded-md border border-fog px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:h-11',
    current ? 'bg-paper-warm text-ink' : 'bg-paper text-graphite hover:bg-paper-warm hover:text-ink'
  )
}

/** A page's body under its bar: one column, at most 50rem, sections between generous gaps. */
export function PageBody(props: { children: React.ReactNode }) {
  return <div className="flex max-w-[50rem] flex-col gap-10 px-4 py-6 sm:px-10 sm:py-8">{props.children}</div>
}

/**
 * A page body as a tab of a page that fills the window beside a list
 * (Backlinks, Prospects): on a wide screen it scrolls on its own, so the bar
 * and the sidebar stay where they are.
 */
export function PagePane(props: { children: React.ReactNode }) {
  return (
    <div className="min-h-0 flex-1 lg:overflow-y-auto">
      <PageBody>{props.children}</PageBody>
    </div>
  )
}

export function Empty(props: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-2 text-ash">
      <p className="max-w-[55ch]">{props.children}</p>
      {props.action}
    </div>
  )
}

export function Mono(props: { children: React.ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[0.8125rem] tabular', props.className)}>{props.children}</span>
}

/** A state that waits on the operator, such as Paused: an amber dot and its word (DESIGN.md, Pill). */
export function Pill(props: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-full border border-fog px-2 text-xs font-medium whitespace-nowrap text-alert-amber-deep tint-alert-amber">
      <span aria-hidden className="size-1.5 rounded-full bg-[var(--tint)]" />
      {props.children}
    </span>
  )
}

/** How something Stepradar works with stands: green while it works, amber where it waits on the operator, fog where nothing needs it. */
export type StatusTone = 'ok' | 'waits' | 'off'

const STATUS_DOTS: Record<StatusTone, string> = { ok: 'bg-field-green', waits: 'bg-alert-amber', off: 'bg-fog' }

/** An 8px dot in a status tone. Decorative: the words beside it say how it stands. */
export function StatusDot(props: { tone: StatusTone; className?: string }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', STATUS_DOTS[props.tone], props.className)} />
}

/** One line on how something stands, after its dot: the session, the extension. */
export function StatusLine(props: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <p className="flex gap-2 text-sm">
      {/* Centred on the first line, so a line that wraps keeps its dot beside its start. */}
      <StatusDot tone={props.tone} className="mt-1.5" />
      <span>{props.children}</span>
    </p>
  )
}

/** Whether the browser sizes a textarea to its text by itself (`field-sizing: content`). */
const SIZES_TO_CONTENT = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content')

/**
 * Grows with its text up to 60% of the window, then scrolls (DESIGN.md,
 * Input / Textarea), so a long draft is read whole instead of through a
 * three-line slot. A browser without `field-sizing` gets the same from the
 * text's scroll height. Takes a `ref` like the element (React 19 passes it as
 * a prop).
 */
export function Textarea(props: React.ComponentProps<'textarea'>) {
  const { className, ref, ...rest } = props
  const node = React.useRef<HTMLTextAreaElement | null>(null)
  React.useLayoutEffect(() => {
    const field = node.current
    if (SIZES_TO_CONTENT || field === null) return
    const fit = () => {
      field.style.height = 'auto'
      field.style.height = `${field.scrollHeight + 2}px`
    }
    fit()
    // A field in a hidden tab panel measures nothing; it fits again once it shows, or the window's width moves its lines.
    let width = field.clientWidth
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return
      width = field.clientWidth
      fit()
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [props.value])
  return (
    <textarea
      {...rest}
      ref={(element) => {
        node.current = element
        if (typeof ref === 'function') return ref(element)
        if (ref) ref.current = element
        return undefined
      }}
      className={cn('field h-auto max-h-[60vh] min-h-20 resize-y py-2 leading-relaxed [field-sizing:content]', className)}
    />
  )
}

/**
 * Someone else's words, clamped to six lines with a control that shows
 * them whole, so a long thread never pushes the operator's own draft off the
 * screen. The control shows only when the clamp hides something.
 */
export function ClampedText(props: { text: string; more: string; lines?: 3 | 6; className?: string }) {
  const [whole, setWhole] = React.useState(false)
  const [clipped, setClipped] = React.useState(false)
  const node = React.useRef<HTMLParagraphElement>(null)
  const id = React.useId()
  React.useLayoutEffect(() => {
    const element = node.current
    if (element === null || whole) return
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [props.text, whole])
  return (
    <>
      <p
        ref={node}
        id={id}
        className={cn('whitespace-pre-line', { [props.lines === 3 ? 'line-clamp-3' : 'line-clamp-6']: !whole }, props.className)}
      >
        {props.text}
      </p>
      {(clipped || whole) && (
        <button
          type="button"
          aria-expanded={whole}
          aria-controls={id}
          onClick={() => setWhole((current) => !current)}
          className="mt-1 inline-flex items-center self-start rounded-sm text-xs font-medium text-ash outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11"
        >
          {whole ? 'Show less' : props.more}
        </button>
      )}
    </>
  )
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props
  return <input {...rest} className={cn('field', className)} />
}

/**
 * A field's label (DESIGN.md, Field): 13px 500 ink. A label that carries a counter or a Save at its right is written
 * by hand, and reads the same through this; so does the name of a part of a section (Searches, under Where it listens).
 */
export const FIELD_LABEL = 'text-[13px] font-medium text-ink'

/**
 * A labelled control. The hint sits outside the label, so it is not read as
 * part of the control's name; a single control is described by it instead.
 */
export function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
  const hintId = React.useId()
  const described =
    props.hint && React.isValidElement<{ 'aria-describedby'?: string }>(props.children)
      ? React.cloneElement(props.children, { 'aria-describedby': hintId })
      : props.children
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1.5">
        <span className={FIELD_LABEL}>{props.label}</span>
        {described}
      </label>
      {props.hint && (
        <span id={hintId} className="text-xs text-ash">
          {props.hint}
        </span>
      )}
    </div>
  )
}

export function Skeleton(props: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-hairline-strong', props.className)} />
}

export function ErrorLine(props: { children: React.ReactNode }) {
  return <p className="text-[13px] break-words text-signal-red-deep">{props.children}</p>
}

/**
 * Whether an optional slot holds something to show. A caller writes
 * `cond && <X />`, which hands a slot `false` (or `null`) when there is
 * nothing, and a slot that rendered its wrapper anyway would leave a gap.
 */
function filled(node: React.ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== ''
}

/** A count beside a title or a tab: plain ash numerals, never a status. */
export function Count(props: { value: number; className?: string }) {
  return <span className={cn('text-xs font-normal text-ash tabular', props.className)}>{props.value}</span>
}

/**
 * A section of a page (DESIGN.md, Section): a title with its count, at most one
 * line under it, its actions at the right, then the body, on white with no box
 * around it. Its rows and their hairlines keep to the column's edges. Never nested.
 */
export function Card(props: {
  /** Where a link elsewhere lands on the page (`/settings#claude-code`). */
  id?: string
  title?: React.ReactNode
  description?: React.ReactNode
  count?: number
  actions?: React.ReactNode
  children?: React.ReactNode
}) {
  const titleId = React.useId()
  const hasHeader = filled(props.title) || filled(props.actions)
  return (
    <section id={props.id} aria-labelledby={props.title === undefined ? undefined : titleId} className="min-w-0 scroll-mt-6">
      {hasHeader && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pb-3">
          {/* The words take the room the actions leave, so a long line wraps beside them instead of pushing them under it. */}
          <div className="min-w-0 flex-1 basis-[18rem]">
            {props.title !== undefined && (
              <h2 id={titleId} className="flex items-center gap-2 text-title">
                {props.title}
                {props.count !== undefined && <Count value={props.count} />}
              </h2>
            )}
            {filled(props.description) && <p className="mt-0.5 text-[13px] text-ash">{props.description}</p>}
          </div>
          {filled(props.actions) && <div className="flex flex-wrap items-center gap-2">{props.actions}</div>}
        </header>
      )}
      {props.children}
    </section>
  )
}

type AlertTone = 'warning' | 'danger'

const ALERT_TONES: Record<AlertTone, { tint: string; icon: Icon }> = {
  warning: { tint: 'tint-alert-amber', icon: WarningIcon },
  danger: { tint: 'tint-signal-red', icon: WarningCircleIcon },
}

/**
 * Something the operator should see before the rest of the page: a full
 * border and a wash in the tone's tint, its icon, a title and a line. Never
 * a side stripe. Red is a failure, amber waits on the operator.
 */
export function Alert(props: { tone: AlertTone; title: React.ReactNode; children?: React.ReactNode; className?: string }) {
  const tone = ALERT_TONES[props.tone]
  const ToneIcon = tone.icon
  return (
    <div
      className={cn(
        tone.tint,
        'flex flex-wrap items-start gap-x-2.5 gap-y-2 rounded-lg border border-[color-mix(in_srgb,var(--tint)_25%,var(--color-paper))] bg-[color-mix(in_srgb,var(--tint)_6%,var(--color-paper))] px-3.5 py-2.5',
        props.className
      )}
    >
      <ToneIcon aria-hidden size={16} weight="fill" className="mt-0.5 shrink-0 text-[var(--tint)]" />
      <div className="min-w-0 flex-1 basis-48">
        <p className="font-medium text-ink">{props.title}</p>
        {filled(props.children) && <div className="mt-0.5 text-[13px] text-graphite">{props.children}</div>}
      </div>
    </div>
  )
}

/**
 * What the operator opens only when they need it: a summary with a caret and
 * its count, then the rest. A `details` element, so it opens by keyboard and
 * the browser's find opens it too. Nothing interactive sits in the summary.
 */
export function Collapsible(props: {
  summary: React.ReactNode
  count?: number
  meta?: React.ReactNode
  /** Open on first show, for what the operator most likely wants to read; they fold it from there. */
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  return (
    <details className="group" open={props.defaultOpen}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md py-1 text-[13px] font-medium text-graphite outline-none select-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <CaretRightIcon
          aria-hidden
          size={12}
          weight="bold"
          className="shrink-0 text-ash transition-transform duration-150 ease-out-quint group-open:rotate-90"
        />
        <span>{props.summary}</span>
        {props.count !== undefined && <Count value={props.count} />}
        {filled(props.meta) && <span className="ml-auto text-xs font-normal text-ash">{props.meta}</span>}
      </summary>
      <div className="pt-2">{props.children}</div>
    </details>
  )
}
