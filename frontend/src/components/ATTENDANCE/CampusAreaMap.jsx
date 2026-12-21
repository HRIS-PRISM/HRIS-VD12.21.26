import React, { useEffect, useRef, useState } from 'react';
import { Box, IconButton, InputBase, Typography } from '@mui/material';
import { AdsClickOutlined, Search } from '@mui/icons-material';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { T } from '../LEAVE/soStyles';

// Where the map opens before an area is chosen. A view only: nothing is saved from it.
const startViews = { 0: [[14.5995, 120.9842], 12], 1: [[14.28, 120.87], 10] };
const number = value => (value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value));
const MAX_POINTS = 50;
const round = point => [Number(point.lat.toFixed(7)), Number(point.lng.toFixed(7))];
const dot = (size, fill, border, cursor) => L.divIcon({
 className: '', iconSize: [size, size],
 html: `<div style="width:${size}px;height:${size}px;box-sizing:border-box;border-radius:50%;background:${fill};border:2px solid ${border};box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:${cursor}"></div>`,
});

// Finds a place so the map can jump there. It moves the view only; the area is still set on the map.
// OpenStreetMap's search service does not allow search-as-you-type, so it runs on Enter or the button.
function PlaceSearch({ onGo }) {
 const [text, setText] = useState(''), [results, setResults] = useState([]), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
 const search = async () => {
  const query = text.trim();
  if (!query || busy) return;
  setBusy(true); setResults([]); setMessage('Searching...');
  try {
   const response = await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: 'jsonv2', limit: '5', countrycodes: 'ph', q: query })}`);
   if (!response.ok) throw new Error('search failed');
   const found = await response.json();
   setResults(found); setMessage(found.length ? '' : 'No place found. Try a street, school or city name.');
  } catch { setMessage('Search is unavailable. Try again in a moment.'); }
  finally { setBusy(false); }
 };
 const choose = place => {
  const [south, north, west, east] = place.boundingbox.map(Number);
  onGo([[south, west], [north, east]]);
  setResults([]); setText(place.display_name.split(',')[0]);
 };
 return <Box sx={{ position: 'absolute', top: 10, left: 10, zIndex: 2, width: 320, maxWidth: 'calc(100% - 70px)', borderRadius: 2, bgcolor: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.18)', overflow: 'hidden' }}>
  <Box sx={{ display: 'flex', alignItems: 'center', pl: 1.5, pr: 0.5 }}>
   <InputBase fullWidth value={text} placeholder="Search a place or address" inputProps={{ 'aria-label': 'Search a place or address' }} onChange={e => { setText(e.target.value); setResults([]); setMessage(''); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} sx={{ fontSize: '0.8rem' }}/>
   <IconButton size="small" aria-label="Search" disabled={busy || !text.trim()} onClick={search}><Search sx={{ fontSize: 18 }}/></IconButton>
  </Box>
  {message && <Typography sx={{ px: 1.5, py: 0.75, fontSize: '0.72rem', color: T.muted, borderTop: `1px solid ${T.divider}` }}>{message}</Typography>}
  {results.map(place => <Box component="button" type="button" key={place.place_id} onClick={() => choose(place)} sx={{ display: 'block', width: '100%', textAlign: 'left', px: 1.5, py: 0.75, border: 0, borderTop: `1px solid ${T.divider}`, bgcolor: '#fff', cursor: 'pointer', font: 'inherit', fontSize: '0.74rem', color: T.text, '&:hover': { bgcolor: '#faf8f7' } }}>{place.display_name}</Box>)}
 </Box>;
}

// boundary: null shows the circle; an array of [lat, lng] corners shows the drawn shape.
export default function CampusAreaMap({ branch, latitude, longitude, radius, boundary, others = [], disabled, onPick, onRadius, onBoundary, onExpand, onDone, height = 200 }) {
 const node = useRef(null), map = useRef(null), area = useRef(null), context = useRef(null);
 // Map handlers outlive a render, so they read the latest props through a ref.
 const latest = useRef({});
 // An edit made on the map must not move the view under the pointer.
 const edited = useRef(false);
 const fromMap = handler => (...args) => { edited.current = true; handler(...args); };
 latest.current = { boundary, disabled, onPick: fromMap(onPick), onRadius: fromMap(onRadius), onBoundary: fromMap(onBoundary), onExpand, onDone };
 // A finished area has a center, or at least three corners.
 latest.current.complete = boundary ? boundary.length >= 3 : number(latitude) !== null && number(longitude) !== null;

 useEffect(() => {
  const instance = L.map(node.current, { scrollWheelZoom: true, zoomControl: false }).setView(...(startViews[Number(branch)] || startViews[0]));
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 22, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(instance);
  L.control.zoom({ position: 'topright' }).addTo(instance);
  instance.on('click', event => {
   const current = latest.current;
   // The small map only opens the large one, so a click there never moves the area.
   if (current.onExpand) { current.onExpand(); return; }
   // Only a view-only large map closes on click. While editing, clicks belong to the area.
   if (current.disabled) { if (current.complete && current.onDone) current.onDone(); return; }
   const point = event.latlng.wrap();
   if (!current.boundary) current.onPick(point.lat.toFixed(7), point.lng.toFixed(7));
   // A new shape is drawn corner by corner; after three, corners are added with the small dots.
   else if (current.boundary.length < 3) current.onBoundary([...current.boundary, round(point)]);
  });
  context.current = L.featureGroup().addTo(instance);
  area.current = L.layerGroup().addTo(instance);
  map.current = instance;
  const observer = new ResizeObserver(() => instance.invalidateSize());
  observer.observe(node.current);
  return () => { observer.disconnect(); instance.remove(); map.current = null; };
 }, [branch]);

 // Move only when the area is off screen or too small to read.
 const show = bounds => {
  if (edited.current) return;
  if (!map.current.getBounds().contains(bounds) || map.current.getZoom() < 15) map.current.fitBounds(bounds, { animate: false, padding: [20, 20], maxZoom: 19 });
 };

 // The small preview dashes every area; the large map keeps the selected one solid.
 const outline = onExpand ? '4 4' : null;
 // Drag handles appear only where the area can be edited: never on the preview or a view-only map.
 const editing = !disabled && !onExpand;

 const drawShape = points => {
  if (!points.length) return;
  const style = { color: T.accent, weight: 2, dashArray: outline, fillOpacity: 0.15, interactive: false };
  const shape = (points.length > 2 ? L.polygon(points, style) : L.polyline(points, style)).addTo(area.current);
  const full = points.length >= MAX_POINTS;
  if (editing) points.forEach((point, index) => {
   const corner = L.marker(point, { icon: dot(14, '#fff', T.accent, 'move'), draggable: true, keyboard: false, title: 'Drag to move. Click to remove.' }).addTo(area.current);
   const moved = () => points.map((p, i) => (i === index ? round(corner.getLatLng().wrap()) : p));
   corner.on('drag', () => shape.setLatLngs(moved()));
   corner.on('dragend', () => latest.current.onBoundary(moved()));
   // Removing a corner never drops a finished shape below three.
   corner.on('click', () => { if (points.length !== 3) latest.current.onBoundary(points.filter((_, i) => i !== index)); });
  });
  if (editing && points.length > 2 && !full) points.forEach((point, index) => {
   const next = points[(index + 1) % points.length];
   const middle = L.marker([(point[0] + next[0]) / 2, (point[1] + next[1]) / 2], { icon: dot(10, T.accent, '#fff', 'copy'), draggable: true, keyboard: false, title: 'Drag to add a point' }).addTo(area.current);
   const added = () => [...points.slice(0, index + 1), round(middle.getLatLng().wrap()), ...points.slice(index + 1)];
   middle.on('drag', () => shape.setLatLngs(added()));
   middle.on('dragend', () => latest.current.onBoundary(added()));
  });
  if (points.length > 2) show(shape.getBounds());
 };

 const drawCircle = () => {
  const lat = number(latitude), lng = number(longitude), metres = number(radius);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
  if (metres > 0) {
   const circle = L.circle([lat, lng], { radius: metres, color: T.accent, weight: 2, dashArray: outline, fillOpacity: 0.15, interactive: false }).addTo(area.current);
   if (editing) {
    // Handle on the east edge of the circle: drag it to resize, within the 20–1,000 m the server accepts.
    const center = L.latLng(lat, lng);
    const edge = size => L.latLng(lat, center.toBounds(size * 2).getEast());
    const measure = point => Math.round(Math.min(1000, Math.max(20, map.current.distance(center, point))));
    const handle = L.marker(edge(metres), { icon: dot(16, '#fff', T.accent, 'ew-resize'), draggable: true, keyboard: false, title: 'Drag to change the radius' }).addTo(area.current);
    handle.bindTooltip(`${Math.round(metres)} m`, { direction: 'top', offset: [0, -8] });
    handle.on('drag', () => { const size = measure(handle.getLatLng()); circle.setRadius(size); handle.setTooltipContent(`${size} m`).openTooltip(); });
    handle.on('dragend', () => { const size = measure(handle.getLatLng()); handle.setLatLng(edge(size)); latest.current.onRadius(String(size)); });
   }
  }
  if (metres > 0 && editing) L.polyline([[lat, lng], [lat, L.latLng(lat, lng).toBounds(metres * 2).getEast()]], { color: T.accent, weight: 1.5, dashArray: '3 4', interactive: false }).addTo(area.current);
  if (onDone && !disabled) {
   // Clicks close the large map, so the center is moved by dragging it.
   const center = L.marker([lat, lng], { icon: dot(16, T.accent, '#fff', 'move'), draggable: true, keyboard: false, title: 'Drag to move the center' }).addTo(area.current);
   center.on('dragend', () => { const point = center.getLatLng().wrap(); latest.current.onPick(point.lat.toFixed(7), point.lng.toFixed(7)); });
  } else L.circleMarker([lat, lng], { radius: 6, color: '#fff', weight: 2, fillColor: T.accent, fillOpacity: 1, interactive: false }).addTo(area.current);
  show(L.latLng(lat, lng).toBounds(Math.max(metres || 0, 50) * 3));
 };

 // The campus's other areas are shown for reference only; they are edited by selecting them.
 const drawOthers = () => {
  context.current.clearLayers();
  const style = { color: T.accent, weight: 1.5, dashArray: '4 4', fillOpacity: 0.07, interactive: false };
  others.forEach(other => {
   const lat = number(other.latitude), lng = number(other.longitude), metres = number(other.radius_m);
   if (other.boundary) { if (other.boundary.length > 2) L.polygon(other.boundary, style).addTo(context.current); }
   else if (lat !== null && lng !== null && metres > 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) L.polygon(Array.from({ length: 48 }, (_, i) => {
    const angle = i * Math.PI / 24, step = metres / 111195;
    return [lat + step * Math.cos(angle), lng + step * Math.sin(angle) / Math.cos(lat * Math.PI / 180)];
   }), style).addTo(context.current);
  });
 };

 useEffect(() => {
  area.current.clearLayers();
  drawOthers();
  // A new, still empty area opens beside the existing ones.
  const blank = boundary ? !boundary.length : number(latitude) === null || number(longitude) === null;
  const bounds = context.current.getBounds();
  if (blank && bounds.isValid()) show(bounds);
  if (boundary) drawShape(boundary);
  else drawCircle();
  edited.current = false;
 }, [latitude, longitude, radius, boundary, disabled, JSON.stringify(others)]);

 const empty = !boundary && (number(latitude) === null || number(longitude) === null);
 const hint = onExpand ? 'Click the map to enlarge'
  : disabled ? (onDone ? 'View only. Choose Edit area to change, or click the map to close' : 'View only')
  : !boundary ? (onDone && !empty ? 'Click or drag to move the center, drag the side dot to resize' : 'Click the map to set the center')
  : boundary.length < 3 ? `Click the map to place corners (${boundary.length} of at least 3)`
  : 'Drag white dots to move, click to remove, drag small dots to add';

 return <Box sx={{ position: 'relative', height: '100%' }}>
  {/* Only the large map is searchable; clicking the small preview just opens it. */}
  {onDone && <PlaceSearch onGo={bounds => map.current?.fitBounds(bounds, { maxZoom: 18 })}/>}
  {/* zIndex keeps Leaflet's layers below the app bar and footer. */}
  <Box ref={node} role="region" aria-label="Campus attendance area map" sx={{ height, position: 'relative', zIndex: 0 }}/>
  {empty && <Box aria-hidden sx={{ position: 'absolute', left: '50%', top: '50%', width: 30, height: 30, transform: 'translate(-50%, -50%)', zIndex: 1, pointerEvents: 'none', borderRadius: '50%', border: `1.5px dashed ${T.accent}`, '&::before, &::after': { content: '""', position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', bgcolor: T.accent }, '&::before': { width: 38, height: '1px' }, '&::after': { width: '1px', height: 38 } }}/>}
  <Box sx={{ position: 'absolute', ...(empty ? { left: '50%', top: 'calc(50% + 26px)', transform: 'translateX(-50%)', whiteSpace: 'nowrap' } : { left: 10, bottom: 10, maxWidth: '62%' }), zIndex: 1, pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.5, borderRadius: 5, bgcolor: 'rgba(255,255,255,0.95)', boxShadow: '0 1px 4px rgba(0,0,0,0.1)' }}>
   <AdsClickOutlined sx={{ fontSize: 13, color: T.muted }}/><Typography sx={{ fontSize: '0.66rem', color: T.text }}>{hint}</Typography>
  </Box>
 </Box>;
}
