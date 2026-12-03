import React, {useState} from 'react';
import {Box, Button, Dialog, Typography} from '@mui/material';
import {HelpOutline as QuestionIcon} from '@mui/icons-material';
import {T, controlsSx} from './soStyles';

// Styled replacement for window.confirm. Usage: if (!(await ask({title, message}))) return;
export default function useSoConfirm() {
  const [pending, setPending] = useState(null);
  const ask = options => new Promise(resolve => setPending({...options, resolve}));
  const answer = value => {
    pending?.resolve(value);
    setPending(current => current && {...current, closed: true});
  };
  const confirmDialog = (
    <Dialog open={!!pending && !pending.closed} onClose={() => answer(false)} fullWidth maxWidth="xs" PaperProps={{sx: {...controlsSx, borderRadius: 3, overflow: 'hidden'}}}>
      <Box sx={{display: 'flex', gap: 1.5, p: 2.5}}>
        <Box sx={{width: 36, height: 36, flexShrink: 0, borderRadius: '10px', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
          <QuestionIcon sx={{fontSize: 20, color: T.accent}} />
        </Box>
        <Box>
          <Typography sx={{fontSize: '0.95rem', fontWeight: 800}}>{pending?.title}</Typography>
          <Typography sx={{fontSize: '0.8rem', color: T.muted, mt: 0.5}}>{pending?.message}</Typography>
        </Box>
      </Box>
      <Box sx={{display: 'flex', justifyContent: 'flex-end', gap: 1, px: 2.5, py: 1.5, borderTop: `1px solid ${T.divider}`, bgcolor: '#faf8f7'}}>
        <Button size="small" variant="outlined" onClick={() => answer(false)}>Cancel</Button>
        <Button size="small" variant="contained" onClick={() => answer(true)}>{pending?.confirmLabel || 'Confirm'}</Button>
      </Box>
    </Dialog>
  );
  return [ask, confirmDialog];
}
