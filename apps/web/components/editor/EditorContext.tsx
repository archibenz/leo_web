'use client';

import {createContext, useContext} from 'react';
import type {StorefrontBrokenDraft, WhiteProduct} from '../../lib/catalogue/types';
import {defaultLocale} from '../../i18n-routing';
import type {DraftKind, EditorTarget} from './types';

export type EditorTab = 'blocks' | 'properties' | 'changes';
export type EditorFormState = {dirty: boolean; busy: boolean; reset: () => void};
export type EditableRegion = {
  id: string;
  label: string;
  owner: {kind: DraftKind; id: string};
  getTarget: () => EditorTarget;
  getElement: () => HTMLElement | null;
};

export type EditorContextValue = {
  editing: boolean;
  sessionEditing: boolean;
  target: EditorTarget | null;
  selectedRegion: string | null;
  open: (target: EditorTarget, regionId?: string) => void;
  close: () => void;
  regions: EditableRegion[];
  selectRegion: (id: string) => void;
  tab: EditorTab;
  setTab: (tab: EditorTab) => void;
  formState: EditorFormState;
  setFormState: (state: EditorFormState) => void;
  operationBusy: boolean;
  setOperationBusy: (busy: boolean) => void;
  guardMessage: string | null;
  canLeave: () => boolean;
  discardLocal: () => void;
  clearDiscardedTarget: (kind: DraftKind, id: string) => void;
  brokenDrafts: StorefrontBrokenDraft[];
  brokenFor: (kind: DraftKind, id: string) => StorefrontBrokenDraft | undefined;
  refresh: () => void;
  locale: string;
  products: WhiteProduct[];
  editableCount: number;
  registerEditable: (region: EditableRegion) => void;
  unregisterEditable: (id: string) => void;
};

export const EMPTY_FORM: EditorFormState = {dirty: false, busy: false, reset: () => {}};
const CLOSED: EditorContextValue = {
  editing: false, sessionEditing: false, target: null, selectedRegion: null,
  open: () => {}, close: () => {}, regions: [], selectRegion: () => {},
  tab: 'blocks', setTab: () => {}, formState: EMPTY_FORM, setFormState: () => {},
  operationBusy: false, setOperationBusy: () => {}, guardMessage: null,
  canLeave: () => true, discardLocal: () => {}, clearDiscardedTarget: () => {},
  brokenDrafts: [], brokenFor: () => undefined, refresh: () => {},
  locale: defaultLocale, products: [], editableCount: 0,
  registerEditable: () => {}, unregisterEditable: () => {},
};
export const EditorContext = createContext<EditorContextValue | null>(null);
export function useEditor(): EditorContextValue {
  return useContext(EditorContext) ?? CLOSED;
}

export function sameEditorTarget(left: EditorTarget | null, right: EditorTarget) {
  return left?.kind === right.kind && left.id === right.id &&
    (left.kind !== 'variant' || right.kind !== 'variant' || left.modelId === right.modelId);
}
