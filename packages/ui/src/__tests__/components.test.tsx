import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Alert, Button, CheckboxField, cx, SelectField, TextField } from '../index.js';

describe('ui components', () => {
  it('cx skips falsy classes', () => {
    expect(cx('a', false, undefined, 'b', null)).toBe('a b');
  });

  it('a loading button is disabled and busy', () => {
    const html = renderToStaticMarkup(<Button loading>Save</Button>);
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('type="button"');
  });

  it('text fields link the label and the error message', () => {
    const html = renderToStaticMarkup(<TextField id="email" label="Email" error="Required" />);
    expect(html).toContain('for="email"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="email-error"');
    expect(html).toContain('id="email-error"');
  });

  it('checkboxes and selects render their label and options', () => {
    expect(renderToStaticMarkup(<CheckboxField id="t" label="I agree" />)).toContain('for="t"');
    const select = renderToStaticMarkup(
      <SelectField label="Coin" options={[{ value: 'a', label: 'A' }]} />,
    );
    expect(select).toContain('<option value="a">A</option>');
  });

  it('error alerts use role=alert', () => {
    expect(renderToStaticMarkup(<Alert tone="error">Oops</Alert>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Alert>Hi</Alert>)).toContain('role="status"');
  });
});
