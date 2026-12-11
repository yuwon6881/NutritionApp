import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LogFoodAiForm } from './LogFoodAiForm';

const baseProps = {
  date: '2026-11-20',
  busy: false,
  preparingPhoto: false,
  mode: 'description' as const,
  onModeChange: () => {},
  description: '150 g coconut rice, one egg, sambal',
  onDescriptionChange: () => {},
  photo: null as string | null,
  onPhotoFile: () => {},
  onClearPhoto: () => {},
  hasSavedReview: false,
  scanDraft: null,
  storageError: '',
  onSubmit: () => {},
  onBackToBarcode: () => {},
};

describe('LogFoodAiForm loading states', () => {
  it('shows an in-place progress line, a screen-reader status, and a quiet inline leave-later hint without redundant Estimating text', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      mode: 'description',
      busy: true,
      scanDraft: {
        version: 1,
        id: 'scan-1',
        date: '2026-11-20',
        mode: 'description',
        description: baseProps.description,
        imageBase64: null,
        status: 'submitted',
      },
    }));
    expect(html).toContain('ai-description-field is-analyzing');
    expect(html).toContain('ai-description-progress');
    expect(html).not.toContain('skeleton-block');
    expect(html).not.toContain('ai-describe-progress');
    expect(html).not.toContain('Estimating nutrients');
    expect(html).not.toContain('class="notice"');
    expect(html).toContain('ai-form-hint');
    expect(html).toContain('You can leave and return later.');
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain('Analyzing meal…');
  });

  it('keeps ScanOverlay and one status announcement in Photo and Label modes while scanning', () => {
    for (const [mode, overlayLabel, buttonLabel] of [
      ['photo', 'Scanning meal…', 'Analyzing meal…'],
      ['label', 'Reading label…', 'Analyzing label…'],
    ] as const) {
      const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
        ...baseProps,
        mode,
        photo: 'dGVzdA==',
        busy: true,
        scanDraft: {
          version: 1,
          id: 'scan-2',
          date: '2026-11-20',
          mode,
          description: '',
          imageBase64: 'dGVzdA==',
          status: 'submitted',
        },
      }));
      expect(html).toContain('ai-photo-preview is-scanning');
      expect(html).toContain('data-scan-overlay');
      expect(html).toContain(overlayLabel);
      expect(html).toContain(buttonLabel);
      expect(html).toContain('You can leave and return later.');
      expect(html).not.toContain('class="notice"');
      expect(html).not.toContain('Estimating nutrients');
      // ScanOverlay already carries role="status", so the form does not announce a second live region.
      expect(html.match(/role="status"/g)).toHaveLength(1);
    }
  });

  it('does not trigger scanning or Analyzing labels while preparing a picked photo', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      mode: 'photo',
      photo: 'dGVzdA==',
      busy: false,
      preparingPhoto: true,
    }));
    expect(html).not.toContain('data-scan-overlay');
    expect(html).not.toContain('ai-photo-preview is-scanning');
    expect(html).toContain('ai-form-hint');
    expect(html).toContain('Preparing photo…');
    expect(html).toContain('Analyze meal');
    expect(html).not.toContain('Analyzing meal…');
  });

  it('renders a saved review banner with CardFeedback instead of a tinted notice box', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      hasSavedReview: true,
    }));
    expect(html).toContain('card-feedback success');
    expect(html).toContain('Analysis ready');
    expect(html).toContain('Review saved analysis');
    expect(html).not.toContain('class="notice"');
  });

  it('renders AI failures once via CardFeedback above the action button with a Quick add fallback', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      description: 'chagee large cup, normal sweet',
      scanDraft: {
        version: 1,
        id: 'scan-1',
        date: '2026-11-20',
        mode: 'description',
        description: 'chagee large cup, normal sweet',
        imageBase64: null,
        status: 'failed',
        error: 'Could not identify the exact drink from that description.',
      },
      onQuickAdd: () => {},
    }));
    expect(html).toContain('card-feedback error');
    expect(html).toContain('Could not estimate meal');
    expect(html).toContain('Could not identify the exact drink from that description.');
    expect(html).toContain('Quick add');
    expect(html).toContain('Try again');
    expect(html).not.toContain('Scan failed. Try again.');
    expect(html.indexOf('card-feedback')).toBeLessThan(html.indexOf('modal-actions'));
  });

  it('clears a stale failed-draft banner as soon as the description changes', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      description: 'chagee jasmine green milk tea large',
      scanDraft: {
        version: 1,
        id: 'scan-1',
        date: '2026-11-20',
        mode: 'description',
        description: 'chagee large cup, normal sweet',
        imageBase64: null,
        status: 'failed',
        error: 'Could not identify the exact drink from that description.',
      },
    }));
    expect(html).not.toContain('card-feedback');
    expect(html).toContain('Analyze meal');
  });
});
