import {forwardRef} from 'react';
import {Button,type ButtonProps} from './Button';
import './topbar-pill.css';

/** Something waiting in the top bar: a small pill to look at inside a thumb's target. It never changes the bar's height. */
export const TopbarPill=forwardRef<HTMLButtonElement,Omit<ButtonProps,'variant'|'size'|'presentation'>&{tone?:'accent'|'quiet'|'error'}>(
  function TopbarPill({tone='accent',className='',children,...props},ref){
    return <Button ref={ref} variant="tertiary" className={`topbar-pill ${className}`.trim()} data-tone={tone} {...props}>
      <span>{children}</span>
    </Button>;
  }
);
