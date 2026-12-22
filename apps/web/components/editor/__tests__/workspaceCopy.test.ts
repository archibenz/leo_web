import {describe, expect, it} from 'vitest';
import en from '../../../messages/en.json';
import ru from '../../../messages/ru.json';
import {workspaceCopy} from '../workspaceCopy';

describe('workspaceCopy', () => {
  it('matches ru.editor.workspace verbatim', () => {
    expect(workspaceCopy('ru')).toEqual(ru.editor.workspace);
  });

  it('matches en.editor.workspace verbatim', () => {
    expect(workspaceCopy('en')).toEqual(en.editor.workspace);
  });

  it('falls back to ru for non-en locales', () => {
    expect(workspaceCopy('fr')).toEqual(ru.editor.workspace);
  });
});
