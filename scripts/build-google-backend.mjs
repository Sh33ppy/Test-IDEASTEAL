import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../google-apps-script/',import.meta.url);
const [config,report,code]=await Promise.all(['PublicConfig.gs','Report.html','Code.gs'].map(name=>readFile(new URL(name,root),'utf8')));
const installed=config+'\nconst PORTAL_REPORT_TEMPLATE = '+JSON.stringify(report)+';\n'+code.replace("HtmlService.createTemplateFromFile('Report')","HtmlService.createTemplate(PORTAL_REPORT_TEMPLATE)");
await writeFile(new URL('Install.gs',root),installed,'utf8');
console.log('Google Apps Script single-file installer ready.');
