// Distinct silhouettes for destinations; details inherit their owning feature.
export const navigationIcons: Record<string,string> = {
 '/':'M3 11 12 3l9 8v10h-6v-7H9v7H3Z',
 '/schedule':'M4 5h16v16H4ZM7 2v6m10-6v6M4 10h16m-12 5h2m4 0h2',
 '/plans':'M7 3h10v4H7ZM5 5H3v17h18V5h-2M7 12h10M7 17h7',
 '/routes':'m4 17 4-7 4 3 4-10 4 14H4Zm3 4h10',
 '/mainlines':'M5 2v20M5 4h14l-3 4 3 4H5',
 '/route-progress':'M3 3v18h18M7 17v-4m5 4V9m5 8V5',
 '/todos':'m3 6 2 2 4-5M12 6h9m-18 9 2 2 4-5m3 3h9m-9 6h9',
 '/ai':'m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z',
 '/sync':'M20 8a8 8 0 0 0-14-3L3 8m0-5v5h5m-4 8a8 8 0 0 0 14 3l3-3m0 5v-5h-5',
 '/overview':'M3 11a9 9 0 0 1 18 0M12 2v3M4 6l2 2m14-2-2 2M7 14l5-5 5 5M12 9v12',
 '/weekly-review':'M4 4h16v18H4ZM8 2v5m8-5v5M7 11h10m-10 4h10m-10 4h6',
 '/templates':'M8 3h13v15H8ZM3 8v13h13M12 7h5m-5 4h5',
 '/settings':'M9 3h6l1 4 4 1v7l-4 1-1 5H9l-1-5-4-1V8l4-1Zm3 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
 '/stats':'M3 12a9 9 0 1 0 9-9v9Zm13-9v5h5a7 7 0 0 0-5-5',
 '/reviews':'M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3Zm9 2v16M6 9h3m6 0h3M6 13h3m6 0h3',
 '/records':'M3 7h18v14H3ZM2 3h20v4H2Zm7 9h6',
 '/route-records':'M4 4h16v17H4ZM8 9h8m-5-3 3 3-3 3M8 16h8',
 '/reminders':'M5 17h14l-2-4V8a5 5 0 0 0-10 0v5Zm4 3a3 3 0 0 0 6 0M12 1v2',
 '/reflection':'M4 4h16v13H9l-5 4Zm4 5h8m-8 4h5',
 '/organize':'M3 3h6v6H3Zm12 0h6v6h-6ZM9 6h6M6 9v9h9m0-3h6v6h-6Z',
 '/exports':'M4 3h10l6 6v12H4ZM14 3v6h6M12 11v7m-3-3 3 3 3-3',
 '/offline':'M3 8a16 16 0 0 1 18 0M6 12a10 10 0 0 1 12 0M9 16a5 5 0 0 1 6 0M12 20h.01M2 2l20 20',
 '/desktop':'M2 3h20v14H2Zm10 14v4m-5 0h10',
 '/help':'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-3 7a3 3 0 1 1 5 2c-2 1-2 2-2 3m0 4h.01',
 '/learn':'m2 8 10-5 10 5-10 5Zm4 3v7a11 11 0 0 0 12 0v-7m4-3v9',
 '/feedback':'M3 3h18v14H8l-5 4Zm5 5h8m-8 4h5',
 '/admin':'m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Zm0 5v6m0 4h.01',
 '/admin/members':'M9 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6M2 21v-5a7 7 0 0 1 14 0v5m1-17a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v3',
 '/admin/ai':'M6 6h12v12H6Zm3 3h6v6H9ZM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',
 '/admin/operations':'M2 12h4l3-8 6 16 3-8h4',
 '/admin/feedback':'M3 4h18v14H8l-5 4Zm6 7 2 2 5-5',
 more:'M4 4h5v5H4Zm11 0h5v5h-5ZM4 15h5v5H4Zm11 0h5v5h-5Z',
};
export function navigationIconKey(path:string):string {
 if(navigationIcons[path])return path;
 return Object.keys(navigationIcons).filter(p=>p!=='/'&&path.startsWith(p+'/')).sort((a,b)=>b.length-a.length)[0]??'more';
}
