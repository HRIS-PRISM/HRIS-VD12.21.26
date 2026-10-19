import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box, Dialog, IconButton, Tooltip } from '@mui/material';
import { Close } from '@mui/icons-material';

// Full-size view of the page — the panel shrinks it to fit, this is for reading it.
const EnlargedDtr = ({ open, width, onClose, children }) => {
  const zoom = width ? Math.min(1, (window.innerWidth - 32) / width) : 1;
  return (
    <Dialog open={open} onClose={onClose} scroll="body" maxWidth={false}
      PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', m: 2, overflow: 'visible', position: 'relative' } }}>
      {open && (
        <>
          <IconButton onClick={onClose} size="small" aria-label="Close"
            sx={{ position: 'absolute', top: 8, right: 8, zIndex: 1, bgcolor: 'rgba(109,35,35,0.12)', color: '#6d2323', '&:hover': { bgcolor: 'rgba(109,35,35,0.22)' } }}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
          <Box sx={{ zoom, width: width || 'max-content', bgcolor: '#fff', borderRadius: '8px', overflow: 'hidden' }}>
            {children}
          </Box>
        </>
      )}
    </Dialog>
  );
};

/**
 * Screen-only: scales a fixed-mm `.dtr-page` to fit the available panel width.
 * Print/PDF builds its own unscaled HTML, so this never affects output size.
 * `enlargeable` lets a click open the page full-size, like the payslip preview.
 */
export default function DtrFitPreview({
  children,
  maxScale = 1,
  minScale = 0.42,
  enlargeable = false,
}) {
  const [enlarged, setEnlarged] = useState(false);
  const viewportRef = useRef(null);
  const contentRef = useRef(null);
  const [metrics, setMetrics] = useState({ scale: 1, w: 0, h: 0 });

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;

    let raf = 0;
    const measure = () => {
      const page = content.querySelector('.dtr-page') || content.firstElementChild;
      if (!page) return;
      // offset* ignores CSS transforms — natural print size in px
      const needW = page.offsetWidth;
      const needH = page.offsetHeight;
      if (!needW || !needH) return;

      const availW = Math.max(0, viewport.clientWidth);
      let scale = availW > 0 ? availW / needW : 1;
      scale = Math.min(maxScale, Math.max(minScale, scale));
      if (scale > 1) scale = 1;

      setMetrics((prev) => {
        if (
          Math.abs(prev.scale - scale) < 0.002 &&
          prev.w === needW &&
          prev.h === needH
        ) {
          return prev;
        }
        return { scale, w: needW, h: needH };
      });
    };

    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };

    const ro = new ResizeObserver(schedule);
    ro.observe(viewport);
    ro.observe(content);
    schedule();
    const t = window.setTimeout(schedule, 120);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [maxScale, minScale]);

  const { scale, w, h } = metrics;
  const scaledW = w ? w * scale : '100%';
  const scaledH = h ? h * scale : 'auto';

  return (
    <Box
      ref={viewportRef}
      className="dtr-screen-fit"
      sx={{
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        display: 'flex',
        justifyContent: 'center',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      <Box
        sx={{
          width: scaledW,
          height: scaledH,
          position: 'relative',
          flexShrink: 0,
          maxWidth: '100%',
        }}
      >
        <Tooltip title={enlargeable ? 'Click to enlarge' : ''} placement="top" arrow>
          <Box
            ref={contentRef}
            onClick={enlargeable ? () => setEnlarged(true) : undefined}
            sx={{
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              width: w || 'max-content',
              willChange: 'transform',
              cursor: enlargeable ? 'zoom-in' : undefined,
            }}
          >
            {children}
          </Box>
        </Tooltip>
      </Box>
      {enlargeable && (
        <EnlargedDtr open={enlarged} width={w} onClose={() => setEnlarged(false)}>
          {children}
        </EnlargedDtr>
      )}
    </Box>
  );
}
