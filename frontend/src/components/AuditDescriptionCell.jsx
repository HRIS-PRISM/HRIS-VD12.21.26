import { Box, Typography } from '@mui/material';

const C = {
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
};

/** Description column: what was done, then labelled details (Period, Remarks, …). */
const AuditDescriptionCell = ({ description }) => {
  const { text, meta = [] } = description || {};
  return (
    <Box>
      <Typography
        sx={{
          fontSize: '0.78rem',
          fontWeight: 500,
          color: C.text,
          lineHeight: 1.4,
          wordBreak: 'break-word',
        }}
      >
        {text || '—'}
      </Typography>
      {meta.length > 0 ? (
        <Box
          sx={{
            mt: 0.5,
            display: 'grid',
            gridTemplateColumns: 'auto 1fr',
            columnGap: 1,
            rowGap: 0.25,
            alignItems: 'baseline',
          }}
        >
          {meta.map((m, i) => (
            <Box key={i} sx={{ display: 'contents' }}>
              <Typography
                sx={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '0.58rem',
                  fontWeight: 700,
                  color: C.faint,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  whiteSpace: 'nowrap',
                }}
              >
                {m.label}
              </Typography>
              <Typography
                sx={{
                  fontSize: '0.72rem',
                  color: C.muted,
                  lineHeight: 1.35,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {m.value}
              </Typography>
            </Box>
          ))}
        </Box>
      ) : null}
    </Box>
  );
};

export default AuditDescriptionCell;
