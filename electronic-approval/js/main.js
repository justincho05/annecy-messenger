app.addEventListener('input',e=>{if(workDoc&&e.target.id!=='formFind'){dirty=true;if($('#duration'))duration()}})
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}

render()
