import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import Leave from '../components/FORMS/Leave';
export function renderLeaveForm(data){return '<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 portrait;margin:6mm}html,body{margin:0;padding:0;background:white}*{box-sizing:border-box}table{break-inside:avoid}#leave-form-content{margin:0 auto!important}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>'+renderToStaticMarkup(<Leave data={data} printOnly/> )+'</body></html>';}
