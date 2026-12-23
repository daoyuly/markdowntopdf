import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  List,
  ListChecks,
  Loader2,
  Maximize2,
  Minimize2,
  Palette,
  Play,
  X,
} from 'lucide-react'
import SlideCanvas from './SlideCanvas'
import {
  extractSlides,
  type Slide,
  type SlideDeck,
} from '../utils/slidesExtraction'
import {
  getSavedSlideTheme,
  saveSlideTheme,
  SLIDE_THEMES,
  type SlideThemeId,
} from '../utils/slideThemes'
import { computeSlideScale, SLIDE_HEIGHT, SLIDE_WIDTH } from '../utils/slideCanvas'
import {
  findOverflowingSlides,
  measureSlideOverflow,
  type SlideOverflowIssue,
} from '../utils/slidesPreflight'
import { trackStatEvent } from '../services/analytics'

interface SlidesViewProps {
  content: string
  documentName: string
  onExit: () => void
}

type KeyboardLockNavigator = Navigator & {
  keyboard?: {
    lock?: (keys: string[]) => Promise<void>
    unlock?: () => void
  }
}

const CHROME_HIDE_MS = 2500
const POSITION_STORAGE_PREFIX = 'mdp_slides_position_v1:'
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const contentFingerprint = (text: string): string => {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

const readSavedSlideIndex = (
  documentName: string,
  total: number,
  contentLength: number,
  contentHash: string
): number => {
  if (total === 0) return 0
  try {
    const raw = sessionStorage.getItem(`${POSITION_STORAGE_PREFIX}${documentName || 'untitled'}`)
    if (!raw) return 0
    const parsed = JSON.parse(raw) as {
      index?: unknown
      total?: unknown
      contentLength?: unknown
      contentHash?: unknown
    }
    if (
      parsed.total === total &&
      parsed.contentLength === contentLength &&
      parsed.contentHash === contentHash &&
      typeof parsed.index === 'number' &&
      Number.isInteger(parsed.index) &&
      parsed.index >= 0 &&
      parsed.index < total
    ) {
      return parsed.index
    }
  } catch {
    // Session storage is a convenience only; a fresh deck still opens at page 1.
  }
  return 0
}

const slideExcerpt = (slide: Slide, fallback: string): string => {
  if (slide.title) return slide.title
  const text = slide.content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[#>*_`~|[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.slice(0, 56) || fallback
}

const SlidesView = ({ content, documentName, onExit }: SlidesViewProps) => {
  const { t } = useTranslation()
  const deck: SlideDeck = useMemo(() => extractSlides(content), [content])
  const total = deck.slides.length
  const contentHash = useMemo(() => contentFingerprint(content), [content])
  const [index, setIndex] = useState(() =>
    readSavedSlideIndex(documentName, total, content.length, contentHash)
  )
  const [canvasScale, setCanvasScale] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [theme, setTheme] = useState<SlideThemeId>(() => getSavedSlideTheme())
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [isPresenting, setIsPresenting] = useState(false)
  const [chromeVisible, setChromeVisible] = useState(true)
  const [enterHintVisible, setEnterHintVisible] = useState(false)
  const [blackout, setBlackout] = useState<'black' | 'white' | null>(null)
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [preflightOpen, setPreflightOpen] = useState(false)
  const [preflightChecking, setPreflightChecking] = useState(false)
  const [preflightError, setPreflightError] = useState<string | null>(null)
  const [overflowIssues, setOverflowIssues] = useState<SlideOverflowIssue[] | null>(null)
  const [currentOverflow, setCurrentOverflow] = useState({ vertical: 0, horizontal: 0 })
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const themeMenuRef = useRef<HTMLDivElement>(null)
  const chromeTimerRef = useRef<number | null>(null)
  const fullscreenRequestedRef = useRef(false)
  const keyboardLockedRef = useRef(false)
  const wasFullscreenRef = useRef(false)
  const isPresentingRef = useRef(isPresenting)
  const preflightRunRef = useRef(0)
  const wasOverlayOpenRef = useRef(false)
  const wheelStateRef = useRef({ lastAt: 0, used: false, accumulated: 0 })

  const currentIndex = total === 0 ? 0 : Math.min(index, total - 1)
  const slide = total > 0 ? deck.slides[currentIndex] : null
  const showChrome = !isPresenting || chromeVisible

  const releaseKeyboardLock = useCallback(() => {
    if (!keyboardLockedRef.current) return
    keyboardLockedRef.current = false
    try {
      ;(navigator as KeyboardLockNavigator).keyboard?.unlock?.()
    } catch {
      // Keyboard Lock is a progressive enhancement; losing the lock is safe.
    }
  }, [])

  const leavePresentation = useCallback(() => {
    releaseKeyboardLock()
    setIsPresenting(false)
    setChromeVisible(true)
    setBlackout(null)
    setOverviewOpen(false)
    setThemeMenuOpen(false)
    fullscreenRequestedRef.current = false
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    }
  }, [releaseKeyboardLock])

  useEffect(() => {
    preflightRunRef.current += 1
    setOverflowIssues(null)
    setPreflightChecking(false)
    setPreflightOpen(false)
    setPreflightError(null)
  }, [deck, theme])

  useEffect(() => {
    if (total === 0) return
    try {
      sessionStorage.setItem(
        `${POSITION_STORAGE_PREFIX}${documentName || 'untitled'}`,
        JSON.stringify({
          index: currentIndex,
          total,
          contentLength: content.length,
          contentHash,
        })
      )
    } catch {
      // Position persistence is optional; presenting must never fail because
      // session storage is unavailable or full.
    }
  }, [contentHash, currentIndex, documentName, total, content.length])

  const goTo = useCallback(
    (next: number) => {
      const target = Math.max(0, Math.min(total - 1, next))
      if (target === currentIndex) {
        const element = scrollRef.current
        if (element) element.scrollTop = 0
        return
      }
      setIndex(target)
    },
    [currentIndex, total]
  )

  const closePreflight = useCallback(() => {
    // Invalidate an in-flight scan: after the dialog is dismissed its result
    // must never be written back or used to bypass the export check.
    preflightRunRef.current += 1
    setPreflightChecking(false)
    setPreflightOpen(false)
  }, [])

  const step = useCallback(
    (direction: -1 | 1, unit: 'line' | 'page' = 'page') => {
      const element = scrollRef.current
      if (unit === 'line' && element) {
        const max = Math.max(0, element.scrollHeight - element.clientHeight)
        const canScroll = direction > 0 ? element.scrollTop < max - 0.5 : element.scrollTop > 0.5
        if (canScroll) {
          const amount = Math.max(40, Math.round(element.clientHeight * 0.1))
          element.scrollTop = Math.max(0, Math.min(max, element.scrollTop + direction * amount))
          return
        }
      }
      if (direction > 0) {
        if (currentIndex < total - 1) goTo(currentIndex + 1)
      } else if (currentIndex > 0) {
        goTo(currentIndex - 1)
      }
    },
    [currentIndex, goTo, total]
  )

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = 0
  }, [currentIndex])

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return undefined
    const update = () => {
      const style = getComputedStyle(stage)
      const horizontalPadding =
        (Number.parseFloat(style.paddingLeft) || 0) +
        (Number.parseFloat(style.paddingRight) || 0)
      const verticalPadding =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0)
      const next = computeSlideScale(
        stage.clientWidth - horizontalPadding,
        stage.clientHeight - verticalPadding
      )
      setCanvasScale((previous) => (Math.abs(previous - next) < 0.0001 ? previous : next))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(stage)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return undefined
    const update = () => {
      const { vertical, horizontal } = measureSlideOverflow(element)
      setCurrentOverflow((previous) =>
        previous.vertical === vertical && previous.horizontal === horizontal
          ? previous
          : { vertical, horizontal }
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    window.addEventListener('resize', update)
    let alive = true
    void document.fonts?.ready.then(() => {
      if (alive) update()
    })
    return () => {
      alive = false
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [currentIndex, theme])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return undefined
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaY) < 0.5) return
      const state = wheelStateRef.current
      const now = performance.now()
      if (now - state.lastAt > 160) {
        state.used = false
        state.accumulated = 0
      }
      state.lastAt = now

      const max = Math.max(0, element.scrollHeight - element.clientHeight)
      const forward = event.deltaY > 0
      const atBoundary = forward
        ? element.scrollTop >= max - 0.5
        : element.scrollTop <= 0.5
      if (!atBoundary) return

      // Stop native overscroll when there is no more content in that
      // direction, then turn one page per continuous gesture.
      event.preventDefault()
      if (state.used) return
      if (Math.sign(state.accumulated) !== Math.sign(event.deltaY)) state.accumulated = 0
      state.accumulated += event.deltaY
      if (Math.abs(state.accumulated) < 24) return
      state.accumulated = 0
      state.used = true
      step(forward ? 1 : -1)
    }
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [currentIndex, step])

  const clearChromeTimer = useCallback(() => {
    if (chromeTimerRef.current !== null) {
      window.clearTimeout(chromeTimerRef.current)
      chromeTimerRef.current = null
    }
  }, [])

  const scheduleChromeHide = useCallback(() => {
    clearChromeTimer()
    const hideWhenIdle = () => {
      const active = document.activeElement
      if (
        active instanceof HTMLElement &&
        active.closest('[data-testid="slides-topbar"], [data-testid="slides-footer"]')
      ) {
        // A keyboard user is working inside the revealed controls. Do not
        // unmount the focused button out from under them; poll again later.
        chromeTimerRef.current = window.setTimeout(hideWhenIdle, CHROME_HIDE_MS)
        return
      }
      chromeTimerRef.current = null
      setChromeVisible(false)
    }
    chromeTimerRef.current = window.setTimeout(hideWhenIdle, CHROME_HIDE_MS)
  }, [clearChromeTimer])

  useEffect(() => {
    if (!isPresenting) {
      clearChromeTimer()
      return undefined
    }
    if (!chromeVisible || themeMenuOpen || overviewOpen || preflightOpen) {
      clearChromeTimer()
      return undefined
    }
    scheduleChromeHide()
    return clearChromeTimer
  }, [
    chromeVisible,
    clearChromeTimer,
    isPresenting,
    overviewOpen,
    preflightOpen,
    scheduleChromeHide,
    themeMenuOpen,
  ])

  useEffect(() => () => clearChromeTimer(), [clearChromeTimer])

  useEffect(() => {
    if (!isPresenting) {
      setEnterHintVisible(false)
      return undefined
    }
    const timer = window.setTimeout(() => setEnterHintVisible(false), 3000)
    return () => window.clearTimeout(timer)
  }, [isPresenting])

  useEffect(() => {
    wasFullscreenRef.current = Boolean(document.fullscreenElement)
    const handleFullscreen = () => {
      const next = Boolean(document.fullscreenElement)
      setIsFullscreen(next)
      // Browsers often consume the first Escape themselves to leave
      // fullscreen. If our presentation had requested that fullscreen, make
      // the same gesture end the presentation too instead of leaving an
      // invisible-chrome show in a window.
      if (
        wasFullscreenRef.current &&
        !next &&
        isPresentingRef.current &&
        fullscreenRequestedRef.current
      ) {
        fullscreenRequestedRef.current = false
        leavePresentation()
      }
      wasFullscreenRef.current = next
    }
    document.addEventListener('fullscreenchange', handleFullscreen)
    return () => document.removeEventListener('fullscreenchange', handleFullscreen)
  }, [leavePresentation])

  useEffect(() => {
    isPresentingRef.current = isPresenting
  }, [isPresenting])

  useEffect(
    () => () => {
      releaseKeyboardLock()
      if (document.fullscreenElement === rootRef.current) {
        void document.exitFullscreen().catch(() => {})
      }
    },
    [releaseKeyboardLock]
  )

  useEffect(() => {
    if (!themeMenuOpen) return undefined
    const handlePointerDown = (event: PointerEvent) => {
      if (!themeMenuRef.current?.contains(event.target as Node)) setThemeMenuOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [themeMenuOpen])

  useEffect(() => {
    const root = rootRef.current
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      const interactive = Boolean(
        target?.closest('button, a, input, textarea, select, [contenteditable="true"]')
      )
      const active = document.activeElement

      if (event.key === 'Tab') {
        if (isPresenting && !chromeVisible) {
          event.preventDefault()
          setChromeVisible(true)
          scheduleChromeHide()
          return
        }
        if (!root) return
        // When a modal layer is open, keep Tab inside that layer instead of
        // cycling through controls that are visually behind its backdrop.
        const scope =
          root.querySelector<HTMLElement>('[data-testid="slides-preflight"]') ??
          root.querySelector<HTMLElement>('[data-testid="slides-overview"]') ??
          root
        const focusable = Array.from(
          scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((element) => element.getClientRects().length > 0)
        if (focusable.length === 0) {
          event.preventDefault()
          scope.focus()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (!scope.contains(active) || active === scope) {
          event.preventDefault()
          ;(event.shiftKey ? last : first).focus()
          return
        }
        if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
          return
        }
        if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
        return
      }

      if (event.key === 'Escape') {
        if (blackout) {
          event.preventDefault()
          setBlackout(null)
          return
        }
        if (preflightOpen) {
          event.preventDefault()
          closePreflight()
          return
        }
        if (themeMenuOpen) {
          event.preventDefault()
          setThemeMenuOpen(false)
          return
        }
        if (overviewOpen) {
          event.preventDefault()
          setOverviewOpen(false)
          return
        }
        if (isPresenting) {
          event.preventDefault()
          leavePresentation()
          return
        }
        if (document.fullscreenElement) return
        event.preventDefault()
        onExit()
        return
      }

      if (preflightOpen || themeMenuOpen) return
      if (event.altKey || event.ctrlKey || event.metaKey) return

      const lower = event.key.toLowerCase()
      if (isPresenting && (lower === 'b' || lower === 'w')) {
        event.preventDefault()
        const targetBlank = lower === 'b' ? 'black' : 'white'
        setBlackout((previous) => (previous === targetBlank ? null : targetBlank))
        return
      }
      if (blackout) return
      if (lower === 'g') {
        event.preventDefault()
        setOverviewOpen((previous) => !previous)
        return
      }
      if (overviewOpen) return

      let action: 'next' | 'prev' | 'first' | 'last' | null = null
      let unit: 'line' | 'page' = 'page'
      switch (event.key) {
        case 'ArrowRight':
        case 'PageDown':
          action = 'next'
          break
        case 'ArrowDown':
          action = 'next'
          unit = 'line'
          break
        case 'ArrowLeft':
        case 'PageUp':
          action = 'prev'
          break
        case 'ArrowUp':
          action = 'prev'
          unit = 'line'
          break
        case 'Home':
          action = 'first'
          break
        case 'End':
          action = 'last'
          break
        case 'Enter':
          if (interactive) return
          action = 'next'
          break
        case ' ':
          if (interactive) return
          action = event.shiftKey ? 'prev' : 'next'
          break
        default:
          return
      }
      event.preventDefault()
      if (action === 'first') goTo(0)
      else if (action === 'last') goTo(total - 1)
      else step(action === 'next' ? 1 : -1, unit)
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    blackout,
    chromeVisible,
    closePreflight,
    goTo,
    isPresenting,
    leavePresentation,
    onExit,
    overviewOpen,
    preflightOpen,
    scheduleChromeHide,
    step,
    themeMenuOpen,
    total,
  ])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    rootRef.current?.focus()
    return () => {
      previous?.focus()
    }
  }, [])

  useEffect(() => {
    if (isPresenting) rootRef.current?.focus()
  }, [isPresenting])

  useEffect(() => {
    const overlayOpen = overviewOpen || preflightOpen || themeMenuOpen
    if (wasOverlayOpenRef.current && !overlayOpen) rootRef.current?.focus()
    wasOverlayOpenRef.current = overlayOpen
  }, [overviewOpen, preflightOpen, themeMenuOpen])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await rootRef.current?.requestFullscreen?.()
    } catch {
      // Fullscreen can be denied by the browser; the fixed overlay still works.
    }
  }

  const enterPresentation = async () => {
    setThemeMenuOpen(false)
    setOverviewOpen(false)
    closePreflight()
    setExportError(null)
    setBlackout(null)
    setChromeVisible(false)
    setEnterHintVisible(true)
    setIsPresenting(true)
    rootRef.current?.focus()
    try {
      if (!document.fullscreenElement && rootRef.current?.requestFullscreen) {
        fullscreenRequestedRef.current = true
        await rootRef.current.requestFullscreen()
      } else if (document.fullscreenElement) {
        fullscreenRequestedRef.current = document.fullscreenElement === rootRef.current
      }
      if (document.fullscreenElement === rootRef.current) {
        const keyboard = (navigator as KeyboardLockNavigator).keyboard
        if (keyboard?.lock) {
          try {
            await keyboard.lock(['Escape'])
            if (isPresentingRef.current) keyboardLockedRef.current = true
            else keyboard.unlock?.()
          } catch {
            // Fullscreen still works on browsers without Keyboard Lock.
          }
        }
      }
    } catch {
      fullscreenRequestedRef.current = false
    }
  }

  const revealChrome = () => {
    if (!isPresenting || themeMenuOpen || overviewOpen || preflightOpen) return
    if (!chromeVisible) setChromeVisible(true)
    scheduleChromeHide()
  }

  const chooseTheme = (nextTheme: SlideThemeId) => {
    setTheme(nextTheme)
    saveSlideTheme(nextTheme)
    setThemeMenuOpen(false)
  }

  const scanSlides = async (): Promise<SlideOverflowIssue[] | null> => {
    const run = ++preflightRunRef.current
    setPreflightOpen(true)
    setPreflightError(null)
    setPreflightChecking(true)
    try {
      const issues = await findOverflowingSlides(deck, theme)
      if (run !== preflightRunRef.current) return null
      setOverflowIssues(issues)
      return issues
    } catch (error) {
      if (run !== preflightRunRef.current) return null
      console.error('Slide preflight failed:', error)
      setPreflightError(t('slides.checkFailed'))
      return null
    } finally {
      if (run === preflightRunRef.current) setPreflightChecking(false)
    }
  }

  const handleCheck = () => {
    if (preflightChecking) return
    void scanSlides()
  }

  const handleExportSlides = async () => {
    if (isExporting || preflightChecking) return
    setExportError(null)
    let issues = overflowIssues
    if (issues === null) {
      issues = await scanSlides()
      if (issues === null) return
    }
    if (issues.length > 0) {
      setPreflightOpen(true)
      return
    }
    closePreflight()
    setIsExporting(true)
    try {
      const { generateSlidesPDF } = await import('../utils/slidesPdfGenerator')
      await generateSlidesPDF(deck, documentName || t('documents.untitled'), theme)
      trackStatEvent('pdf_export')
    } catch (error) {
      console.error('Slide PDF export failed:', error)
      setExportError(t('slides.exportFailed'))
    } finally {
      setIsExporting(false)
    }
  }

  const jumpToSlide = (target: number) => {
    goTo(target)
    setOverviewOpen(false)
    rootRef.current?.focus()
  }

  const jumpToOverflow = (target: number) => {
    goTo(target)
    closePreflight()
    rootRef.current?.focus()
  }

  const liveLabel = slide
    ? `${t('slides.counter', { current: currentIndex + 1, total })}${
        slide.title
          ? ` — ${slide.title}${slide.continued ? ` ${t('slides.continued')}` : ''}`
          : ''
      }`
    : t('slides.empty')

  const documentLabel = documentName || t('documents.untitled')
  const topbarTitle = slide?.title
    ? `${slide.title}${slide.continued ? ` ${t('slides.continued')}` : ''}`
    : documentLabel
  const overflowAmount = Math.max(currentOverflow.vertical, currentOverflow.horizontal)
  const hasCurrentOverflow = currentOverflow.vertical > 1 || currentOverflow.horizontal > 1
  const chromeClass = isPresenting
    ? 'absolute inset-x-0 top-0 z-30 bg-gray-950/90 backdrop-blur-sm'
    : ''

  return (
    <div
      ref={rootRef}
      className={`slides-view fixed inset-0 z-[80] flex flex-col bg-gray-950 text-white outline-none ${
        isPresenting && !chromeVisible ? 'cursor-none' : ''
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={t('slides.title')}
      tabIndex={-1}
      data-testid="slides-view"
      data-presenting={isPresenting ? 'true' : 'false'}
      data-chrome-visible={showChrome ? 'true' : 'false'}
      onPointerMove={revealChrome}
    >
      <p className="sr-only" aria-live="polite">
        {liveLabel}
      </p>

      {showChrome && (
        <div
          data-testid="slides-topbar"
          className={`relative flex min-h-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm text-gray-300 sm:px-5 ${chromeClass}`}
        >
          <span
            data-testid="slides-topbar-title"
            title={topbarTitle}
            className="w-full min-w-0 truncate text-center font-medium text-gray-100 xl:absolute xl:left-1/2 xl:top-1/2 xl:w-auto xl:max-w-[30rem] xl:-translate-x-1/2 xl:-translate-y-1/2"
          >
            {topbarTitle}
          </span>
          {!isPresenting && (
            <button
              type="button"
              onClick={handleCheck}
              disabled={preflightChecking}
              data-testid="slides-overflow-badge"
              data-overflow={hasCurrentOverflow ? 'true' : 'false'}
              className={`flex shrink-0 items-center gap-1 rounded px-2 py-1.5 hover:bg-white/10 ${
                hasCurrentOverflow ? 'text-amber-300' : 'text-gray-300 hover:text-white'
              }`}
              aria-label={
                hasCurrentOverflow
                  ? `${t('slides.check')} · ${t('slides.overflowBadge')} +${overflowAmount}px`
                  : t('slides.check')
              }
              title={
                hasCurrentOverflow
                  ? `${t('slides.checkHint')} · ${t('slides.overflowBadge')} +${overflowAmount}px`
                  : t('slides.checkHint')
              }
            >
              <ListChecks size={16} aria-hidden="true" />
              <span className="hidden 2xl:inline">
                {preflightChecking ? t('slides.checking') : t('slides.check')}
              </span>
            </button>
          )}
          <div className="relative ml-auto flex shrink-0 items-center gap-0.5" ref={themeMenuRef}>
            <button
              type="button"
              onClick={() => setOverviewOpen(true)}
              aria-label={t('slides.overview')}
              title={t('slides.overviewHint')}
              className="rounded p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
            >
              <List size={16} aria-hidden="true" />
            </button>
            {!isPresenting && (
              <button
                type="button"
                onClick={() => void handleExportSlides()}
                disabled={isExporting || preflightChecking}
                className="flex items-center gap-1 rounded px-2 py-1.5 text-gray-300 hover:bg-white/10 hover:text-white disabled:cursor-wait disabled:opacity-50"
                aria-label={t('slides.exportPdf')}
                title={t('slides.exportPdf')}
              >
                {isExporting ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} aria-hidden="true" />
                )}
                <span className="hidden 2xl:inline">
                  {isExporting ? t('slides.exporting') : t('slides.exportPdf')}
                </span>
              </button>
            )}
            {!isPresenting && (
              <button
                type="button"
                onClick={() => void enterPresentation()}
                className="flex items-center gap-1 rounded bg-blue-500 px-2.5 py-1.5 text-white hover:bg-blue-400"
                aria-label={t('slides.present')}
                title={t('slides.presentHint')}
              >
                <Play size={16} aria-hidden="true" />
                <span className="hidden sm:inline">{t('slides.present')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setThemeMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={themeMenuOpen}
              aria-label={t('slides.theme')}
              title={t('slides.theme')}
              className="flex items-center gap-1 rounded px-2 py-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
            >
              <Palette size={16} aria-hidden="true" />
              <span className="hidden sm:inline">{t('slides.theme')}</span>
            </button>
            {themeMenuOpen && (
              <div
                role="menu"
                aria-label={t('slides.theme')}
                className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border border-white/10 bg-gray-900 p-1.5 shadow-xl"
              >
                {SLIDE_THEMES.map((option) => {
                  const selected = theme === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      autoFocus={selected}
                      onClick={() => chooseTheme(option.id)}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-white/10 ${
                        selected ? 'bg-white/10 text-white' : 'text-gray-300'
                      }`}
                    >
                      <span
                        className="flex h-6 w-8 shrink-0 overflow-hidden rounded border border-white/20"
                        aria-hidden="true"
                      >
                        {option.swatches.map((color) => (
                          <span
                            key={color}
                            className="flex-1"
                            style={{ backgroundColor: color }}
                          />
                        ))}
                      </span>
                      <span>{t(option.nameKey)}</span>
                      {selected && <Check size={14} className="ml-auto shrink-0" />}
                    </button>
                  )
                })}
              </div>
            )}
            {!isPresenting && (
              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="rounded p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
                aria-label={isFullscreen ? t('editor.exitFullscreen') : t('editor.fullscreen')}
                title={isFullscreen ? t('editor.exitFullscreen') : t('editor.fullscreen')}
              >
                {isFullscreen ? (
                  <Minimize2 size={16} aria-hidden="true" />
                ) : (
                  <Maximize2 size={16} aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
              aria-label={t('slides.exit')}
              title={t('slides.exit')}
            >
              <X size={16} aria-hidden="true" />
              <span className="hidden sm:inline">{t('slides.exit')}</span>
            </button>
          </div>
        </div>
      )}

      {!isPresenting && total > 0 && (
        <div className="h-0.5 shrink-0 bg-gray-800">
          <div
            className="h-full bg-blue-400 transition-[width] duration-200"
            style={{ width: `${((currentIndex + 1) / total) * 100}%` }}
          />
        </div>
      )}

      <div
        ref={stageRef}
        className={
          isPresenting
            ? 'absolute inset-0 z-0 flex items-center justify-center'
            : 'flex min-h-0 flex-1 items-center justify-center p-3 sm:p-5'
        }
      >
        {slide ? (
          <div
            data-testid="slides-canvas-frame"
            data-slide-scale={canvasScale}
            className="relative shrink-0"
            style={{
              width: SLIDE_WIDTH * canvasScale,
              height: SLIDE_HEIGHT * canvasScale,
            }}
          >
            <SlideCanvas
              key={slide.id}
              slide={slide}
              definitions={deck.definitions}
              theme={theme}
              scrollable
              documentRef={scrollRef}
              ariaLabel={t('slides.counter', { current: currentIndex + 1, total })}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `scale(${canvasScale})`,
                transformOrigin: 'top left',
                visibility: canvasScale > 0 ? 'visible' : 'hidden',
              }}
            />
          </div>
        ) : (
          <p className="text-center text-lg text-gray-300">{t('slides.empty')}</p>
        )}
      </div>

      {showChrome && total > 0 && (
        <div
          data-testid="slides-footer"
          className={`flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-3 text-sm text-gray-400 sm:pb-4 ${
            isPresenting
              ? 'absolute inset-x-0 bottom-0 z-30 bg-gray-950/90 pt-2 backdrop-blur-sm'
              : ''
          }`}
        >
          <span className="hidden sm:inline">{t('slides.keyboardHint')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                step(-1)
                rootRef.current?.focus()
              }}
              disabled={currentIndex === 0}
              className="rounded-full p-2 text-gray-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label={t('slides.previous')}
              title={t('slides.previous')}
            >
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setOverviewOpen(true)}
              aria-label={t('slides.overview')}
              title={t('slides.overviewHint')}
              className="min-w-[4.5rem] rounded px-2 py-1 text-center tabular-nums hover:bg-white/10"
            >
              {currentIndex + 1} / {total}
            </button>
            <button
              type="button"
              onClick={() => {
                step(1)
                rootRef.current?.focus()
              }}
              disabled={currentIndex === total - 1}
              className="rounded-full p-2 text-gray-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label={t('slides.next')}
              title={t('slides.next')}
            >
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {showChrome && overflowIssues && overflowIssues.length > 0 && !isPresenting && !preflightOpen && (
        <div
          className="pointer-events-none absolute bottom-16 left-1/2 z-20 -translate-x-1/2 rounded-full border border-amber-400/40 bg-gray-900/95 px-3 py-1.5 text-xs text-amber-200 shadow-lg"
          role="status"
        >
          {t('slides.checkedIssuesBadge', {
            count: overflowIssues.length,
          })}
        </div>
      )}

      {showChrome && exportError && (
        <div
          role="alert"
          className="absolute bottom-16 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-red-400/40 bg-red-950/95 px-3 py-2 text-sm text-red-100 shadow-xl"
        >
          <span>{exportError}</span>
          <button
            type="button"
            onClick={() => setExportError(null)}
            aria-label={t('slides.close')}
            className="rounded p-0.5 hover:bg-white/10"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {isPresenting && enterHintVisible && !chromeVisible && (
        <div
          data-testid="slides-presenting-hint"
          className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded bg-black/60 px-3 py-1.5 text-xs text-gray-300"
        >
          {t('slides.presentingHint')}
        </div>
      )}

      {overviewOpen && (
        <div
          className="absolute inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 sm:p-8"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setOverviewOpen(false)
          }}
        >
          <div
            data-testid="slides-overview"
            role="dialog"
            aria-modal="true"
            aria-label={t('slides.overview')}
            className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/10 bg-gray-900 shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div>
                <h2 className="text-base font-semibold text-white">{t('slides.overview')}</h2>
                <p className="mt-0.5 text-xs text-gray-400">
                  {t('slides.overviewCount', { total })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverviewOpen(false)}
                aria-label={t('slides.close')}
                title={t('slides.close')}
                autoFocus
                className="rounded p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <ol className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto p-3 sm:grid-cols-3 sm:p-4">
              {deck.slides.map((entry, entryIndex) => {
                const issue = overflowIssues?.find((item) => item.slideIndex === entryIndex)
                const label = slideExcerpt(entry, t('slides.untitledSlide'))
                const current = entryIndex === currentIndex
                return (
                  <li key={entry.id}>
                    <button
                      type="button"
                      aria-current={current ? 'true' : undefined}
                      onClick={() => jumpToSlide(entryIndex)}
                      className={`flex h-full w-full items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                        current
                          ? 'border-blue-400 bg-blue-500/15 text-white'
                          : 'border-white/10 bg-white/[0.03] text-gray-300 hover:border-white/30 hover:bg-white/10'
                      }`}
                    >
                      <span className="w-5 shrink-0 pt-0.5 text-right text-xs tabular-nums text-gray-500">
                        {entryIndex + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">
                          {label}
                          {entry.continued && (
                            <span className="ml-1 text-xs text-gray-400">
                              {t('slides.continued')}
                            </span>
                          )}
                        </span>
                        {issue && (
                          <span className="mt-1 flex items-center gap-1 text-xs text-amber-300">
                            <AlertTriangle size={12} aria-hidden="true" />
                            {t('slides.overflowBadge')}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>
        </div>
      )}

      {preflightOpen && (
        <div
          className="absolute inset-0 z-[75] flex items-center justify-center bg-black/70 p-3 sm:p-8"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) closePreflight()
          }}
        >
          <div
            data-testid="slides-preflight"
            role="dialog"
            aria-modal="true"
            aria-label={t('slides.preflightTitle')}
            className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-white/10 bg-gray-900 shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <h2 className="text-base font-semibold text-white">{t('slides.preflightTitle')}</h2>
              <button
                type="button"
                onClick={closePreflight}
                aria-label={t('slides.close')}
                title={t('slides.close')}
                autoFocus
                className="rounded p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 overflow-y-auto px-4 py-4 text-sm">
              {preflightChecking ? (
                <p className="flex items-center gap-2 text-gray-300">
                  <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                  {t('slides.checking')}
                </p>
              ) : preflightError ? (
                <p className="text-red-300" role="alert">
                  {preflightError}
                </p>
              ) : overflowIssues && overflowIssues.length > 0 ? (
                <>
                  <p className="font-medium text-amber-200">
                    {t('slides.checkIssues', { count: overflowIssues.length })}
                  </p>
                  <p className="mt-1 text-gray-400">{t('slides.checkIssuesHint')}</p>
                  <ul className="mt-3 space-y-1.5">
                    {overflowIssues.map((issue) => {
                      const number = issue.slideIndex + 1
                      const title = issue.title || t('slides.untitledSlide')
                      return (
                        <li key={issue.slideIndex}>
                          <button
                            type="button"
                            onClick={() => jumpToOverflow(issue.slideIndex)}
                            className="flex w-full items-center gap-2 rounded-md border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-left text-amber-100 hover:bg-amber-400/10"
                          >
                            <span className="w-10 shrink-0 text-xs tabular-nums text-amber-300">
                              {number} / {total}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{title}</span>
                            <span className="shrink-0 text-xs text-amber-300">
                              +{Math.max(issue.vertical, issue.horizontal)} px
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              ) : overflowIssues ? (
                <p className="flex items-center gap-2 text-emerald-300">
                  <CheckCircle2 size={18} aria-hidden="true" />
                  {t('slides.checkClean', { total })}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 justify-end border-t border-white/10 px-4 py-3">
              <button
                type="button"
                onClick={closePreflight}
                className="rounded-md bg-white/10 px-3 py-1.5 text-sm text-gray-100 hover:bg-white/20"
              >
                {t('slides.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {blackout && (
        <div
          data-testid="slides-blackout"
          role="button"
          aria-label={t('slides.blackoutHint')}
          tabIndex={0}
          className={`absolute inset-0 z-[90] cursor-pointer ${
            blackout === 'black' ? 'bg-black' : 'bg-white'
          }`}
          onPointerDown={() => setBlackout(null)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setBlackout(null)
            }
          }}
        />
      )}
    </div>
  )
}

export default SlidesView
