import React, { useEffect, useRef } from 'react';
import { Box, Typography } from '@mui/material';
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

// boundary: null shows the circle; an array of [lat, lng] corners shows the drawn shape.
export default function CampusAreaMap({ branch, latitude, longitude, radius, boundary, disabled, onPick, onRadius, onBoundary }) {
 const node = useRef(null), map = useRef(null), area = useRef(null);
 // Map handlers outlive a render, so they read the latest props through a ref.
 const latest = useRef({});
 latest.current = { boundary, disabled, onPick, onRadius, onBoundary };

 useEffect(() => {
  // Wheel zoom stays off so scrolling the page does not get caught by the map.
  const instance = L.map(node.current, { scrollWheelZoom: false }).setView(...(startViews[Number(branch)] || startViews[0]));
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(instance);
  instance.on('click', event => {
   const current = latest.current;
   if (current.disabled) return;
   const point = event.latlng.wrap();
   if (!current.boundary) current.onPick(point.lat.toFixed(7), point.lng.toFixed(7));
   // A new shape is drawn corner by corner; after three, corners are added with the small dots.
   else if (current.boundary.length < 3) current.onBoundary([...current.boundary, round(point)]);
  });
  area.current = L.layerGroup().addTo(instance);
  map.current = instance;
  const observer = new ResizeObserver(() => instance.invalidateSize());
  observer.observe(node.current);
  return () => { observer.disconnect(); instance.remove(); map.current = null; };
 }, [branch]);

 // Move only when the area is off screen or too small to read.
 const show = bounds => {
  if (!map.current.getBounds().contains(bounds) || map.current.getZoom() < 15) map.current.fitBounds(bounds, { animate: false, padding: [20, 20] });
 };

 const drawShape = points => {
  if (!points.length) return;
  const style = { color: T.accent, weight: 2, fillOpacity: 0.15, interactive: false };
  const shape = (points.length > 2 ? L.polygon(points, style) : L.polyline(points, style)).addTo(area.current);
  const full = points.length >= MAX_POINTS;
  points.forEach((point, index) => {
   const corner = L.marker(point, { icon: dot(14, '#fff', T.accent, 'move'), draggable: !disabled, keyboard: false, title: 'Drag to move. Click to remove.' }).addTo(area.current);
   if (disabled) return;
   const moved = () => points.map((p, i) => (i === index ? round(corner.getLatLng().wrap()) : p));
   corner.on('drag', () => shape.setLatLngs(moved()));
   corner.on('dragend', () => latest.current.onBoundary(moved()));
   // Removing a corner never drops a finished shape below three.
   corner.on('click', () => { if (points.length !== 3) latest.current.onBoundary(points.filter((_, i) => i !== index)); });
  });
  if (!disabled && points.length > 2 && !full) points.forEach((point, index) => {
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
   const circle = L.circle([lat, lng], { radius: metres, color: T.accent, weight: 2, fillOpacity: 0.15, interactive: false }).addTo(area.current);
   if (!disabled) {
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
  L.circleMarker([lat, lng], { radius: 6, color: '#fff', weight: 2, fillColor: T.accent, fillOpacity: 1, interactive: false }).addTo(area.current);
  show(L.latLng(lat, lng).toBounds(Math.max(metres || 0, 50) * 3));
 };

 useEffect(() => {
  area.current.clearLayers();
  if (boundary) drawShape(boundary);
  else drawCircle();
 }, [latitude, longitude, radius, boundary, disabled]);

 const hint = !boundary ? 'Click the map to set the center. Drag the white dot on the circle’s edge to change the radius.'
  : boundary.length < 3 ? `Click the map to place corners (${boundary.length} of at least 3).`
  : 'Drag a white dot to move a corner, click it to remove it, or drag a small dot to add one.';

 return <Box>
  {/* zIndex keeps Leaflet's layers below the app bar and footer. */}
  <Box ref={node} role="region" aria-label="Campus attendance area map" sx={{ height: 340, borderRadius: 2, border: `1px solid ${T.divider}`, position: 'relative', zIndex: 0 }}/>
  <Typography sx={{ fontSize: '0.68rem', color: T.muted, mt: 0.5 }}>{hint}</Typography>
 </Box>;
}
