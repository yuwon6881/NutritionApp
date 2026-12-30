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
  it('keeps a sent description readable over one working line and one announced sentence', () => {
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
    expect(html).toContain('ai-description-field is-sent');
    expect(html.match(/class="working-line"/g)).toHaveLength(1);
    expect(html).not.toContain('spin-icon');
    expect(html).not.toContain('skeleton-block');
    expect(html).not.toContain('class="notice"');
    expect(html).toContain('Estimating your meal');
    expect(html).toContain('You can leave and return later.');
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain('Analyzing meal…');
  });

  it('leaves the photo as it was sent, with one thing moving and one announcement, while an answer is awaited', () => {
    for (const [mode, status, buttonLabel] of [
      ['photo', 'Estimating your meal', 'Analyzing meal…'],
      ['label', 'Reading the label', 'Analyzing label…'],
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
      expect(html).toContain(`role="status"><strong>${status}<`);
      // The picture is alone in its frame: no light, mark or control over it.
      expect(html).toMatch(/<figure class="ai-photo-preview"[^>]*><img[^>]*><\/figure>/);
      expect(html).not.toContain('Retake');
      // The working line is the only thing that moves.
      expect(html.match(/class="working-line"/g)).toHaveLength(1);
      expect(html).not.toContain('spin-icon');
      expect(html).toContain(buttonLabel);
      expect(html).toContain('You can leave and return later.');
      expect(html).not.toContain('class="notice"');
      expect(html.match(/role="status"/g)).toHaveLength(1);
    }
  });

  it('rests the working line while a saved request waits to be resumed', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      mode: 'photo',
      photo: 'dGVzdA==',
      pending: false,
      scanDraft: {
        version: 1,
        id: 'scan-3',
        date: '2026-11-20',
        mode: 'photo',
        description: '',
        imageBase64: 'dGVzdA==',
        status: 'submitted',
      },
    }));
    expect(html).toContain('class="working-line" data-still="true"');
    expect(html).toContain('Waiting for the result');
    expect(html).toContain('Resume analysis');
  });

  it('does not start the wait or Analyzing labels while preparing a picked photo', () => {
    const html = renderToStaticMarkup(createElement(LogFoodAiForm, {
      ...baseProps,
      mode: 'photo',
      photo: 'dGVzdA==',
      busy: false,
      preparingPhoto: true,
    }));
    expect(html).not.toContain('working-line');
    expect(html).not.toContain('Estimating your meal');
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
