import React from 'react';
import ReactDOM from 'react-dom/client';
import {App} from './App';
import {HmiPreview} from './hmi/hmi-preview';
import './App.css';

// 预览模式有两条入口：
//   1. `?preview=1` —— 直接打开 5173 调试用；
//   2. `window.__A2UI_PREVIEW_MODE__` —— 控制台那块「屏幕」的 iframe 是 srcdoc，
//      它的 window.location 永远是 about:srcdoc、search 为空，URL 参数传不进去，
//      所以由控制台在 srcdoc 里先设这个标记。
// 命中任一条就只画 1920×1200 的车机画面，不跑 gallery 的侧栏 / 生成面板。
type PreviewWindow = Window & {__A2UI_PREVIEW_MODE__?: boolean};
const previewWindow = window as PreviewWindow;
const previewOnly =
  previewWindow.__A2UI_PREVIEW_MODE__ === true ||
  new URLSearchParams(window.location.search).get('preview') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{previewOnly ? <HmiPreview /> : <App />}</React.StrictMode>,
);
