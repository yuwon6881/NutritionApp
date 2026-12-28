import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { pagePaths } from './src/lib/appHistory.ts';
import { NUTRITION_SHORTCUTS } from './src/lib/nutritionShortcuts.ts';
import { preloadLatinFont } from './scripts/preload-latin-font';
import { bootShell } from './scripts/boot-shell';
import { splitFiles } from './scripts/split-files';
const apiTarget = process.env.NUTRITION_API ?? 'http://127.0.0.1:5087';
const viewPaths = new Set<string>(Object.values(pagePaths));
const serveView:Parameters<import('vite').Connect.Server['use']>[0]=(request,_,next)=>{
  const path=request.url?.split('?')[0];
  if(path&&path!=='/'&&viewPaths.has(path))request.url='/index.html';
  next();
};
const proxy = { '/api': { target: apiTarget, changeOrigin: false }, '/health': { target: apiTarget, changeOrigin: false } };
export default defineConfig({
  appType:'mpa',
  define:{__APP_VERSION__:JSON.stringify(process.env.npm_package_version??'development')},
  plugins:[{name:'nutrition-view-routes',configureServer:server=>{server.middlewares.use(serveView);},configurePreviewServer:server=>{server.middlewares.use(serveView);}},react(),preloadLatinFont(),bootShell(),splitFiles(),VitePWA({strategies:'injectManifest',srcDir:'src',filename:'sw.ts',registerType:'prompt',injectRegister:false,devOptions:{enabled:true,type:'module'},manifest:{id:'/',name:'Nutrition',short_name:'Nutrition',description:'Food, weight, and nutrition targets.',start_url:'/',scope:'/',display:'standalone',display_override:['standalone'],background_color:'#F6F6F9',theme_color:'#F6F6F9',categories:['health','lifestyle'],prefer_related_applications:false,icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/icon-maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'},{src:'/icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}],shortcuts:NUTRITION_SHORTCUTS.map(shortcut=>({name:shortcut.name,short_name:shortcut.shortName,description:shortcut.description,url:shortcut.url,icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png'}]})),share_target:{action:'/share-target',method:'POST',enctype:'multipart/form-data',params:{files:[{name:'image',accept:['image/jpeg','image/png','image/webp','image/*']}]}}},injectManifest:{globPatterns:['**/*.{js,css,html,svg,png,woff2}'],
    // Cached on first use instead of at install: the barcode fallback decoder, Ask AI panel, push messaging, and non-Latin font subsets.
    globIgnores:['**/barcode-zxing-*.js','**/AiAssistantPanel-*.js','**/PersonalApiTokens-*.js','**/firebase-push-*.js','**/{NativeBarcodeScanner,ReminderReadiness,reminderReadiness,nativeShortcuts,nativeIncomingImage,nativeAppBridge,nativeOutbox,nativeWidget,nativeExportFile,nativeShare,androidAutoSubscribe}-*.js','**/plus-jakarta-sans-{cyrillic-ext,vietnamese}-*.woff2']}})],
  build:{
    // Native-only surfaces already ship in the APK; let ESM load their dependencies on demand.
    modulePreload:{resolveDependencies:(filename,dependencies)=>/\/(IncomingPhoto|NativeBarcodeScanner|ReminderReadiness|reminderReadiness|nativeShortcuts|nativeIncomingImage|nativeAppBridge|nativeOutbox|nativeWidget|nativeExportFile|nativeShare)-/.test(filename)?[]:dependencies},
    // Small font subsets must stay same-origin files: CSP does not allow data: fonts.
    assetsInlineLimit:filePath=>/\.(?:woff2?|ttf|otf)$/i.test(filePath)?false:undefined,
    rollupOptions:{output:{codeSplitting:{groups:[
      // Firebase is needed only to enable push reminders; one named chunk lets the precache skip it.
      {name:'firebase-push',test:/[\\/]node_modules[\\/](?:@firebase|firebase)[\\/]/,priority:1},
      // Everything the page starts with is one file. Shared between lazy pages, it would otherwise start as some thirty small ones.
      {name:'core',tags:['$initial']},
    ]},chunkFileNames:chunk=>chunk.moduleIds.some(id=>id.includes('@zxing'))?'assets/barcode-zxing-[hash].js':chunk.moduleIds.some(id=>id.replaceAll('\\','/').includes('/@capacitor/share/'))?'assets/nativeShare-[hash].js':'assets/[name]-[hash].js'}}
  },
  server:{port:5178,proxy},
  preview:{port:5088,proxy}
});
