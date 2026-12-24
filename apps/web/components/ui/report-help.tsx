'use client';

import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { Info } from '@/components/icons';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type InfoState = {
  hover: boolean;
  focus: boolean;
  pinned: boolean;
  dismissed: boolean;
};

export type InfoEvent = 'enter' | 'leave' | 'focus' | 'blur' | 'toggle' | 'dismiss';

export const initialInfoState: InfoState = {
  hover: false,
  focus: false,
  pinned: false,
  dismissed: false,
};

export function infoTransition(state: InfoState, event: InfoEvent): InfoState {
  switch (event) {
    case 'enter':
      return { ...state, hover: true, dismissed: false };
    case 'leave':
      return { ...state, hover: false };
    case 'focus':
      return { ...state, focus: true, dismissed: false };
    case 'blur':
      return { ...state, focus: false };
    case 'toggle':
      return { ...state, pinned: !state.pinned, dismissed: state.pinned };
    case 'dismiss':
      return { hover: false, focus: false, pinned: false, dismissed: true };
  }
}

export const infoOpen = (state: InfoState) =>
  !state.dismissed && (state.hover || state.focus || state.pinned);

export interface ReportHelpProps {
  title: string;
  children: ReactNode;
  compact?: boolean;
  align?: 'start' | 'center' | 'end';
  className?: string;
  portalContainer?: HTMLElement | null;
}

export function ReportHelp({
  title,
  children,
  compact = true,
  align = 'start',
  className,
  portalContainer,
}: ReportHelpProps) {
  const [state, dispatch] = useReducer(infoTransition, initialInfoState);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const focusContent = useRef(false);
  const restoring = useRef(false);

  useEffect(() => {
    if (state.pinned && focusContent.current && content.current) {
      focusContent.current = false;
      content.current.focus();
    }
    if (!state.pinned) {
      focusContent.current = false;
    }
  }, [state.pinned]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const enter = () => {
    if (timer.current) clearTimeout(timer.current);
    dispatch('enter');
  };

  const leave = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => dispatch('leave'), 220);
  };

  const open = infoOpen(state);

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) dispatch('dismiss');
      }}
    >
      <PopoverAnchor asChild>
        <button
          ref={trigger}
          type="button"
          aria-label={title}
          aria-haspopup="dialog"
          aria-expanded={open}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch') enter();
          }}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch') leave();
          }}
          onFocus={(event) => {
            if (restoring.current) {
              restoring.current = false;
              return;
            }
            try {
              if (
                typeof event.currentTarget.matches === 'function' &&
                !event.currentTarget.matches(':focus-visible')
              ) {
                return;
              }
            } catch {
              // Ignore environments without :focus-visible support
            }
            dispatch('focus');
          }}
          onBlur={() => dispatch('blur')}
          onKeyDown={(event) => {
            if (event.key === 'Tab' && !event.shiftKey && !state.pinned) {
              event.preventDefault();
              focusContent.current = true;
              dispatch('toggle');
            }
          }}
          onClick={(event) => {
            if (event.detail === 0 && !state.pinned) focusContent.current = true;
            dispatch('toggle');
          }}
          className={cn(
            'analytics-info-trigger inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full border-0 bg-transparent text-xs text-muted-foreground shadow-none transition-colors hover:!transform-none hover:text-foreground active:!transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
            compact ? 'size-11 sm:min-h-7 sm:size-7' : 'px-2.5',
            className,
          )}
        >
          <Info aria-hidden="true" className="size-4 shrink-0" />
          {!compact && <span>{title}</span>}
        </button>
      </PopoverAnchor>
      <PopoverContent
        ref={content}
        tabIndex={0}
        align={align}
        sideOffset={6}
        portalContainer={portalContainer}
        aria-label={title}
        data-report-help-content="true"
        onEscapeKeyDown={(event) => {
          event.stopPropagation();
          restoring.current = true;
          dispatch('dismiss');
          trigger.current?.focus();
          restoring.current = false;
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (focusContent.current) {
            focusContent.current = false;
            content.current?.focus();
          }
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          if (event.target instanceof Node && trigger.current?.contains(event.target)) {
            event.preventDefault();
          }
        }}
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') enter();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') leave();
        }}
        className="relative w-[min(28rem,calc(100vw-2rem))] overflow-visible rounded-2xl p-0 before:pointer-events-auto before:absolute before:-inset-x-1 before:-bottom-1.5 before:-top-1.5 before:-z-10 before:content-[''] motion-reduce:!animate-none motion-reduce:!transition-none"
      >
        <div className="max-h-[min(70vh,30rem)] overflow-y-auto overscroll-contain rounded-2xl p-4">
          <h3 className="text-sm font-medium text-foreground">{title}</h3>
          <div className="mt-2 space-y-3 text-sm leading-relaxed text-muted-foreground [&_a]:underline [&_a]:underline-offset-4">
            {children}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
