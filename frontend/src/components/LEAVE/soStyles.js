// Shared look for the Staff Development pages (same tokens as Leave Commutation).
export const font = "'Poppins', sans-serif";

export const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  divider: 'rgba(0,0,0,0.08)',
};

export const cardSx = {
  borderRadius: 3,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: '0.5px solid rgba(0,0,0,0.09)',
  overflow: 'hidden',
  bgcolor: '#fff',
};

// Applied to a container so every field and button inside it matches.
export const controlsSx = {
  fontFamily: font,
  '& .MuiTypography-root, & .MuiButton-root, & .MuiInputBase-root, & .MuiFormLabel-root, & .MuiFormHelperText-root, & .MuiChip-root, & .MuiTab-root, & .MuiTableCell-root, & .MuiAlert-root': { fontFamily: font },
  '& .MuiOutlinedInput-root': {
    borderRadius: 2,
    fontSize: '0.875rem',
    backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
  '& .MuiButton-root': { borderRadius: 2, textTransform: 'none', fontWeight: 600 },
  '& .MuiButton-text:not(.MuiButton-colorError)': { color: T.accent },
  '& .MuiButton-outlined': { color: T.accent, borderColor: T.accentBorder },
  '& .MuiButton-outlined:hover': { borderColor: T.accent, bgcolor: T.accentFaint },
  '& .MuiButton-contained:not(.Mui-disabled)': { bgcolor: T.accent, color: '#fff' },
  '& .MuiButton-contained:not(.Mui-disabled):hover': { bgcolor: T.accentDark },
  // App.jsx paints every contained button; three classes here keep disabled ones grey.
  '& .MuiButton-root.MuiButton-contained.Mui-disabled': { backgroundColor: 'rgba(0,0,0,0.12)', color: 'rgba(0,0,0,0.38)' },
  '& .MuiCheckbox-root.Mui-checked': { color: T.accent },
};

export const menuProps = { PaperProps: { sx: { '& .MuiMenuItem-root': { fontFamily: font, fontSize: '0.85rem' } } } };

// The letter still scrolls, but no scrollbar is drawn on the paper.
export const hideScrollbar = (html) => String(html || '').replace('</style>', 'html{scrollbar-width:none}::-webkit-scrollbar{display:none}</style>');

// Prints only the letter: it is loaded into a hidden frame that is removed afterwards.
export const printLetter = (html) => {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.onload = () => {
    const view = frame.contentWindow;
    view.onafterprint = () => frame.remove();
    view.focus();
    view.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 300000);
};

export const dialogProps = { sx: { ...controlsSx, borderRadius: 3 } };

export const cardTitleSx = {
  px: 3.5,
  py: 2,
  bgcolor: T.accentFaint,
  borderBottom: `1px solid ${T.divider}`,
  fontSize: '0.88rem',
  fontWeight: 700,
  color: T.text,
};
