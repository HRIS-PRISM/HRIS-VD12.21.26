import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Dialog, IconButton, Tooltip, Typography } from '@mui/material';
import { Close, ZoomIn, ZoomOut, RestartAlt } from '@mui/icons-material';

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.25;
const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

const zoomBtnSx = {
  bgcolor: 'rgba(109,35,35,0.12)',
  color: '#6d2323',
  '&:hover': { bgcolor: 'rgba(109,35,35,0.22)' },
  '&.Mui-disabled': { color: 'rgba(109,35,35,0.35)' },
};

// Full-size view of the page — the panel shrinks it to fit, this is for reading it.
// Zoom in / out with the buttons, Ctrl + mouse wheel, or Ctrl + / Ctrl -.
const EnlargedDtr = ({ open, width, onClose, children }) => {
  const fitZoom = width ? Math.min(1, (window.innerWidth - 32) / width) : 1;
  const [userZoom, setUserZoom] = useState(1);

  useEffect(() => {
    if (open) setUserZoom(1);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setUserZoom((z) => clampZoom(z + ZOOM_STEP));
      } else if (e.key === '-') {
        e.preventDefault();
        setUserZoom((z) => clampZoom(z - ZOOM_STEP));
      } else if (e.key === '0') {
        e.preventDefault();
        setUserZoom(1);
      }
    };
    // Non-passive so Ctrl + wheel zooms the DTR instead of the whole browser page.
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      setUserZoom((z) => clampZoom(z + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)));
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
    };
  }, [open]);

  const zoom = fitZoom * userZoom;
  return (
    <Dialog open={open} onClose={onClose} scroll="body" maxWidth={false}
      PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', m: 2, overflow: 'visible', position: 'relative' } }}>
      {open && (
        <>
          <Box sx={{ position: 'fixed', top: 12, right: 12, zIndex: 2, display: 'flex', alignItems: 'center', gap: 0.5, bgcolor: '#fff', borderRadius: '20px', px: 0.75, py: 0.5, boxShadow: '0 2px 8px rgba(0,0,0,0.25)' }}>
            <Tooltip title="Zoom out (Ctrl -)">
              <span>
                <IconButton size="small" aria-label="Zoom out" sx={zoomBtnSx}
                  disabled={userZoom <= ZOOM_MIN}
                  onClick={() => setUserZoom((z) => clampZoom(z - ZOOM_STEP))}>
                  <ZoomOut sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Typography sx={{ minWidth: 44, textAlign: 'center', fontSize: 12, fontWeight: 600, color: '#6d2323' }}>
              {Math.round(userZoom * 100)}%
            </Typography>
            <Tooltip title="Zoom in (Ctrl +)">
              <span>
                <IconButton size="small" aria-label="Zoom in" sx={zoomBtnSx}
                  disabled={userZoom >= ZOOM_MAX}
                  onClick={() => setUserZoom((z) => clampZoom(z + ZOOM_STEP))}>
                  <ZoomIn sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="Reset (Ctrl 0)">
              <IconButton size="small" aria-label="Reset zoom" sx={zoomBtnSx} onClick={() => setUserZoom(1)}>
                <RestartAlt sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title="Close">
              <IconButton onClick={onClose} size="small" aria-label="Close" sx={zoomBtnSx}>
                <Close sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Box>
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
