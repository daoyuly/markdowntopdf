import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronLeft, ChevronRight, Maximize2, Minimize2, Palette, X } from 'lucide-react'
import MarkdownDocument from './MarkdownDocument'
import {
  extractSlides,
  withSlideDefinitions,
  type SlideDeck,
} from '../utils/slidesExtraction'
import {
  getSavedSlideTheme,
  saveSlideTheme,
  SLIDE_THEMES,
  type SlideThemeId,
} from '../utils/slideThemes'

interface SlidesViewProps {
  content: string
  documentName: string
  onExit: () => void
}

interface CanvasSize {
  width: number
  height: number
}

const SlidesView = ({ content, documentName, onExit }: SlidesViewProps) => {
  const { t } = useTranslation()
  const deck: SlideDeck = useMemo(() => extractSlides(content), [content])
  const total = deck.slides.length
  const [index, setIndex] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [theme, setTheme] = useState<SlideThemeId>(() => getSavedSlideTheme())
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [canvasSize, setCanvasSize] = useState<CanvasSize>({ width: 0, height: 0 })
  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const themeMenuRef = useRef<HTMLDivElement>(null)
  const scrollAlignRef = useRef<'start' | 'end'>('start')
  const wheelStateRef = useRef({ lastAt: 0, used: false, accumulated: 0 })
  const [scrollEdges, setScrollEdges] = useState({ up: false, down: false })

  const currentIndex = total === 0 ? 0 : Math.min(index, total - 1)
  const slide = total > 0 ? deck.slides[currentIndex] : null
  const renderedContent = slide ? withSlideDefinitions(slide, deck.definitions) : ''

  const updateScrollEdges = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    const max = Math.max(0, element.scrollHeight - element.clientHeight)
    const next = {
      up: element.scrollTop > 0.5,
      down: element.scrollTop < max - 0.5,
    }
    setScrollEdges((previous) =>
      previous.up === next.up && previous.down === next.down ? previous : next
    )
  }, [])

  const goTo = useCallback(
    (next: number, align: 'start' | 'end' = 'start') => {
      const target = Math.max(0, Math.min(total - 1, next))
      if (target === currentIndex) {
        const element = scrollRef.current
        if (element) {
          element.scrollTop = align === 'end' ? element.scrollHeight : 0
          updateScrollEdges()
        }
        return
      }
      scrollAlignRef.current = align
      setIndex(target)
    },
    [currentIndex, total, updateScrollEdges]
  )

  const step = useCallback(
    (direction: -1 | 1, unit: 'line' | 'page' = 'page') => {
      const element = scrollRef.current
      if (element) {
        const max = Math.max(0, element.scrollHeight - element.clientHeight)
        const canScroll = direction > 0 ? element.scrollTop < max - 0.5 : element.scrollTop > 0.5
        if (canScroll) {
          const page = Math.max(40, Math.round(element.clientHeight * 0.85))
          const line = Math.max(40, Math.round(element.clientHeight * 0.1))
          const amount = unit === 'page' ? page : line
          element.scrollTop = Math.max(0, Math.min(max, element.scrollTop + direction * amount))
          updateScrollEdges()
          return
        }
      }
      if (direction > 0) {
        if (currentIndex < total - 1) goTo(currentIndex + 1, 'start')
      } else if (currentIndex > 0) {
        goTo(currentIndex - 1, 'end')
      }
    },
    [currentIndex, goTo, total, updateScrollEdges]
  )

  // Reset to the top after a forward slide change, or to the bottom when
  // moving backwards through a scrollable slide (so that continued scrolling
  // reads it in reverse from its end). The extra layout effect keeps the
  // scroll controls below accurate without an intermediate paint.
  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return
    element.scrollTop = scrollAlignRef.current === 'end' ? element.scrollHeight : 0
    scrollAlignRef.current = 'start'
    updateScrollEdges()
  }, [currentIndex, updateScrollEdges])

  useEffect(() => {
    const element = scrollRef.current
    if (!element) return undefined
    const observer = new ResizeObserver(updateScrollEdges)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    window.addEventListener('resize', updateScrollEdges)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updateScrollEdges)
    }
  }, [currentIndex, renderedContent, updateScrollEdges])

  // Wheel/trackpad uses the same boundary rule as the keyboard: scroll the
  // current slide first and only turn the page once its end has been reached.
  // One continuous wheel gesture can turn at most one page; releasing it and
  // scrolling again is required for the next boundary.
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

      // Stop native overscroll when there is no more content to scroll.
      event.preventDefault()
      if (state.used) return
      if (Math.sign(state.accumulated) !== Math.sign(event.deltaY)) state.accumulated = 0
      state.accumulated += event.deltaY
      if (Math.abs(state.accumulated) < 24) return
      state.accumulated = 0
      state.used = true
      step(forward ? 1 : -1, 'page')
    }
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [step])

  useEffect(() => {
    rootRef.current?.focus()
  }, [])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    const handleFullscreen = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', handleFullscreen)
    return () => document.removeEventListener('fullscreenchange', handleFullscreen)
  }, [])

  useEffect(
    () => () => {
      if (document.fullscreenElement === rootRef.current) {
        void document.exitFullscreen().catch(() => {})
      }
    },
    []
  )

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return undefined
    const update = () => {
      const rect = stage.getBoundingClientRect()
      const width = Math.max(0, Math.min(rect.width, rect.height * (16 / 9)))
      setCanvasSize((previous) => {
        const next = { width: Math.round(width), height: Math.round(width * (9 / 16)) }
        return previous.width === next.width && previous.height === next.height ? previous : next
      })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!themeMenuOpen) return undefined
    const handlePointerDown = (event: PointerEvent) => {
      if (!themeMenuRef.current?.contains(event.target as Node)) setThemeMenuOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [themeMenuOpen])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      const interactive = Boolean(
        target?.closest('button, a, input, textarea, select, [contenteditable="true"]')
      )

      if (event.key === 'Escape' && themeMenuOpen) {
        event.preventDefault()
        setThemeMenuOpen(false)
        return
      }
      if (themeMenuOpen) return
      if (event.key === 'Escape') {
        if (document.fullscreenElement) return
        event.preventDefault()
        onExit()
        return
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return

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
        case ' ':
          if (interactive) return
          action = event.shiftKey ? 'prev' : 'next'
          break
        default:
          return
      }
      event.preventDefault()
      if (action === 'first') goTo(0, 'start')
      else if (action === 'last') goTo(total - 1, 'start')
      else step(action === 'next' ? 1 : -1, unit)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [goTo, onExit, step, themeMenuOpen, total])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await rootRef.current?.requestFullscreen?.()
    } catch {
      // Fullscreen can be denied by the browser; the fixed overlay still works.
    }
  }

  const chooseTheme = (nextTheme: SlideThemeId) => {
    setTheme(nextTheme)
    saveSlideTheme(nextTheme)
    setThemeMenuOpen(false)
  }

  const liveLabel = slide
    ? `${t('slides.counter', { current: currentIndex + 1, total })}${
        slide.title ? ` — ${slide.title}` : ''
      }`
    : t('slides.empty')

  return (
    <div
      ref={rootRef}
      className="slides-view fixed inset-0 z-[80] flex flex-col bg-gray-950 text-white outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={t('slides.title')}
      tabIndex={-1}
      data-testid="slides-view"
    >
      <div className="flex min-h-0 items-center gap-2 px-3 py-2 text-sm text-gray-300 sm:px-5">
        <span className="min-w-0 truncate font-medium text-gray-100">
          {documentName || t('documents.untitled')}
        </span>
        <div className="relative ml-auto" ref={themeMenuRef}>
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
        </div>
        <span className="shrink-0 tabular-nums" aria-live="polite">
          {liveLabel}
        </span>
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="rounded p-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
          aria-label={isFullscreen ? t('editor.exitFullscreen') : t('editor.fullscreen')}
          title={isFullscreen ? t('editor.exitFullscreen') : t('editor.fullscreen')}
        >
          {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <button
          type="button"
          onClick={onExit}
          className="flex shrink-0 items-center gap-1 rounded px-2 py-1.5 text-gray-300 hover:bg-white/10 hover:text-white"
          aria-label={t('slides.exit')}
          title={t('slides.exit')}
        >
          <X size={16} />
          <span className="hidden sm:inline">{t('slides.exit')}</span>
        </button>
      </div>

      {total > 0 && (
        <div className="h-0.5 shrink-0 bg-gray-800">
          <div
            className="h-full bg-blue-400 transition-[width] duration-200"
            style={{ width: `${((currentIndex + 1) / total) * 100}%` }}
          />
        </div>
      )}

      <div ref={stageRef} className="flex min-h-0 flex-1 items-center justify-center p-3 sm:p-5">
        {slide ? (
          <section
            key={slide.id}
            className={`slides-canvas slides-theme-${theme} shrink-0 overflow-hidden rounded-lg shadow-2xl`}
            data-slide-theme={theme}
            data-slide-layout={slide.layout}
            style={{
              width: canvasSize.width > 0 ? canvasSize.width : '100%',
              height: canvasSize.height > 0 ? canvasSize.height : undefined,
              aspectRatio: canvasSize.width > 0 ? undefined : '16 / 9',
            }}
            aria-label={t('slides.counter', { current: currentIndex + 1, total })}
          >
            <div className="slides-canvas-inner h-full w-full overflow-hidden px-[5%] py-[4.5%]">
              <div
                ref={scrollRef}
                className="slides-document h-full overflow-y-auto pr-1"
                onScroll={updateScrollEdges}
              >
                <MarkdownDocument content={renderedContent} />
              </div>
            </div>
          </section>
        ) : (
          <p className="text-center text-lg text-gray-300">{t('slides.empty')}</p>
        )}
      </div>

      {total > 0 && (
        <div className="flex shrink-0 items-center justify-center gap-3 px-4 pb-3 text-sm text-gray-400 sm:pb-4">
          <span className="hidden sm:inline">{t('slides.keyboardHint')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                step(-1, 'page')
                rootRef.current?.focus()
              }}
              disabled={currentIndex === 0 && !scrollEdges.up}
              className="rounded-full p-2 text-gray-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label={t('slides.previous')}
              title={t('slides.previous')}
            >
              <ChevronLeft size={20} />
            </button>
            <span className="min-w-[3.5rem] text-center tabular-nums" aria-live="polite">
              {currentIndex + 1} / {total}
            </span>
            <button
              type="button"
              onClick={() => {
                step(1, 'page')
                rootRef.current?.focus()
              }}
              disabled={currentIndex === total - 1 && !scrollEdges.down}
              className="rounded-full p-2 text-gray-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label={t('slides.next')}
              title={t('slides.next')}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default SlidesView
