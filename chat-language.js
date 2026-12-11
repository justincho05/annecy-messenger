/* Interface labels only. Names, drafts, filenames and conversation content remain user data. */
const interfaceLabels = new Map(`
표시 언어|Langue d’affichage|Display language
팀 워크스페이스|Espace de travail|Team workspace
팀 워크스페이스에 로그인하세요.|Connectez-vous à votre espace de travail.|Sign in to your workspace.
이름|Nom|Name
비밀번호|Mot de passe|Password
초대 코드|Code d’invitation|Invitation code
로그인|Connexion|Sign in
초대 코드로 가입|Créer un compte|Join with invite code
아네시 웍스 접속하기|Ouvrir Annecy Works|Open Annecy Works
쪽지함|Messagerie|Mailbox
시스템 알림 켜기|Activer les notifications|Enable notifications
대화 검색|Rechercher dans les conversations|Search conversations
저장한 메시지|Messages enregistrés|Saved messages
내 멘션|Mes mentions|My mentions
전부 읽기|Tout marquer comme lu|Mark all as read
안 읽은 스레드|Fils non lus|Unread threads
스레드 답장 초안|Brouillons de réponses|Reply drafts
내 초대|Mes invitations|My invitations
즐겨찾기 채널|Canaux favoris|Favorite channels
채널|Canaux|Channels
다이렉트 메시지|Messages directs|Direct messages
나|Moi|Me
전사 관리자|Administrateur|Administrator
로그아웃|Déconnexion|Sign out
AI 요약|Résumé IA|AI summary
요약 기록|Historique des résumés|Summary history
고정 목록|Messages épinglés|Pinned messages
동료 초대|Inviter|Invite colleagues
멤버 제외|Retirer un membre|Remove member
이름 변경|Renommer|Rename
사진·파일 첨부|Joindre des fichiers|Attach files
쪽지 파일 첨부|Joindre un fichier|Attach note files
Shift + Enter로 줄바꿈|Maj + Entrée pour un retour à la ligne|Shift + Enter for a new line
보내기|Envoyer|Send
메시지 보내기|Envoyer le message|Send message
메시지 작성|Rédiger un message|Compose message
메시지에 답장|Répondre au message|Reply to message
메시지 저장|Enregistrer le message|Save message
메시지 고정|Épingler le message|Pin message
메시지 수정·삭제|Modifier ou supprimer|Edit or delete
메시지 삭제 옵션|Options de suppression|Deletion options
반응 추가|Ajouter une réaction|Add reaction
대화 목록 열기|Ouvrir les conversations|Open conversations
채널 만들기|Créer un canal|Create channel
새 다이렉트 메시지|Nouveau message direct|New direct message
내 프로필 수정|Modifier mon profil|Edit my profile
채널 이름|Nom du canal|Channel name
공개 범위|Visibilité|Visibility
초대받은 직원만|Sur invitation|Invited employees only
전체 직원에게 공개|Tous les employés|All employees
동료|Collègue|Colleague
취소|Annuler|Cancel
확인|Confirmer|Confirm
요약 범위|Période du résumé|Summary range
오늘|Aujourd’hui|Today
읽지 않은 대화|Messages non lus|Unread conversation
기간 선택|Choisir les dates|Select dates
시작일|Date de début|Start date
종료일|Date de fin|End date
선택한 대화 텍스트를 OpenAI로 보내 초안을 만듭니다.|Le texte sélectionné est envoyé à OpenAI pour préparer un résumé.|Selected text is sent to OpenAI to draft a summary.
요약하기|Résumer|Summarize
닫기|Fermer|Close
검색|Rechercher|Search
현재 대화만|Cette conversation uniquement|Current conversation only
내가 쓴 메시지만|Mes messages uniquement|My messages only
더 보기|Voir plus|Show more
저장|Enregistrer|Save
다운로드|Télécharger|Download
메시지 스레드|Fil de discussion|Message thread
답장|Réponses|Replies
답장 보내기|Envoyer la réponse|Send reply
참여자|Participants|Participants
메시지 관리|Gérer le message|Manage message
내용|Contenu|Content
수정 저장|Enregistrer les modifications|Save changes
나에게서만 삭제|Supprimer pour moi|Delete for me
모두에게서 삭제|Supprimer pour tous|Delete for everyone
받은 쪽지|Messages reçus|Inbox
보낸 쪽지|Messages envoyés|Sent notes
쪽지 쓰기|Écrire un message|Compose note
이전 쪽지 더 보기|Messages précédents|Older notes
받는 직원|Destinataires|Recipients
쪽지 보내기|Envoyer un message|Send note
쪽지 답장|Répondre|Reply to note
보낸 사람|Expéditeur|Sender
받는 사람|Destinataire|Recipient
답장하기|Répondre|Reply
사진·파일 모아보기|Médias et fichiers|Media and files
이 대화 알림 설정|Notifications|Conversation notifications
접속 상태|Présence|Presence
대기 중인 초대 없음|Aucune invitation en attente|No pending invitations
비공개 채널 · 초대받은 직원만|Canal privé · Sur invitation|Private channel · Invited employees only
공개 채널 · 전체 직원에게 공개|Canal public · Tous les employés|Public channel · All employees
나에게 보이는 채널 이름|Nom personnel du canal|Personal channel name
변경한 이름은 나에게만 보입니다.|Ce nom sera visible uniquement par vous.|Only you will see this name.
표시할 이름|Nom à afficher|Display name
최대 80자. 비워두면 원래 이름으로 돌아갑니다.|80 caractères maximum. Laissez vide pour rétablir le nom initial.|Up to 80 characters. Leave empty to restore the original name.
원래 이름으로|Rétablir le nom|Restore name
채널 공개 범위|Visibilité du canal|Channel visibility
파일당 30MB · 쪽지당 총 100MB · 최대 100개|30 Mo par fichier · 100 Mo par message · 100 fichiers maximum|30 MB per file · 100 MB per note · Up to 100 files
서버 연결이 끊겼습니다. 다시 연결하는 중입니다.|Connexion perdue. Reconnexion en cours.|Connection lost. Reconnecting.
남은 파일 다시 보내기|Renvoyer les fichiers restants|Resend remaining files
수락|Accepter|Accept
비공개 · 변경|Privé · Modifier|Private · Change
공개 · 변경|Public · Modifier|Public · Change
나만 볼 수 있는 대화|Conversation personnelle|Personal conversation
참여자 접속 상태|Présence des participants|Participant presence
제목|Titre|Title
주요 내용|Points importants|Key points
결정 사항|Décisions|Decisions
할 일|À faire|Action items
미결 사항|Questions ouvertes|Open questions
이 대화방에 저장|Enregistrer dans cette conversation|Save to this conversation
아직 저장된 요약이 없습니다.|Aucun résumé enregistré.|No saved summaries yet.
초안을 만드는 중입니다…|Création du brouillon…|Generating draft…
기록을 불러오는 중입니다…|Chargement de l’historique…|Loading history…
이 대화방의 요약 기록에 저장했습니다.|Résumé enregistré dans cette conversation.|Summary saved to this conversation.
검색 결과가 없습니다.|Aucun résultat.|No results.
직원 프로필|Profil du personnel|Employee profile
부서|Service|Department
직무|Fonction|Role
이메일|Courriel|Email
핸드폰|Téléphone|Phone
등록된 사진 없음|Aucune photo|No photo
내 프로필|Mon profil|My profile
내가 보낸 메시지|Mes messages|My messages
언급된 메시지 없음|Aucune mention|No mentions
번역 중…|Traduction en cours…|Translating…
번역을 사용할 수 없습니다.|Traduction indisponible.|Translation unavailable.
원문 보기|Voir l’original|Show original
번역을 사용할 수 없습니다.|Traduction indisponible.|Translation unavailable.
`.trim().split('\n').map(line=>{const [ko,fr,en]=line.split('|');return [ko,{fr,en}]}));
let languageUser=0;
function labelInLanguage(label){
  const lang=document.documentElement.lang;
  if(lang==='ko')return label;
  const fixed=interfaceLabels.get(label)?.[lang];
  if(fixed)return fixed;
  const count=label.match(/^(?:참여자 )?(\d+)명$/);
  if(count)return count[1]+(lang==='fr'?' participants':' members');
  const composer=label.match(/^(.+)에 메시지 보내기$/);
  if(composer)return (lang==='fr'?'Envoyer un message à ':'Message ')+composer[1];
  return label;
}
const initialUiText=[];
const initialWalker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
while(initialWalker.nextNode()){
  const node=initialWalker.currentNode;
  if(interfaceLabels.has(node.data.trim()))initialUiText.push([node,node.data]);
}
const picker=document.getElementById('displayLanguage');
const interfaceAreas='button,label,h1,h2,h3,option,small,.workspaceNav,.desc,#invites,#intro,#threadNote,#summaryStatus,header strong';
function localizeElement(el){
  if(document.documentElement.lang==='ko'||el.closest('script,style,.tagName,#hits,.row,.chatOriginal,#me,.messageText,blockquote'))return;
  if(el.matches(interfaceAreas)||el.closest('.saiControl')){
    for(const node of el.childNodes){
      if(node.nodeType!==Node.TEXT_NODE)continue;
      const key=node.data.trim(),value=labelInLanguage(key);
      if(value!==key)node.data=node.data.replace(key,value);
    }
  }
  for(const attr of ['title','aria-label','placeholder','data-sai-tooltip']){
    const key=el.getAttribute(attr);if(!key)continue;
    const value=labelInLanguage(key);
    if(value!==key)el.setAttribute(attr,value);
  }
}
function scanLabels(el){
  if(el.nodeType!==Node.ELEMENT_NODE)return;
  localizeElement(el);
  for(const node of el.querySelectorAll(interfaceAreas+',[aria-label],[title],[placeholder],.saiLabel'))localizeElement(node);
}
const languageObserver=new MutationObserver(entries=>{
  for(const change of entries){
    localizeElement(change.target);
    for(const node of change.addedNodes)scanLabels(node);
  }
});
function applyLanguage(language,id){
  languageUser=id;
  document.documentElement.lang=language||'ko';
  picker.value=document.documentElement.lang;
  languageObserver.disconnect();
  for(const [node,original] of initialUiText)if(node.isConnected)node.data=original.replace(original.trim(),labelInLanguage(original.trim()));
  if(picker.value!=='ko'){
    scanLabels(document.body);
    languageObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-label','title','placeholder','data-sai-tooltip']});
  }
}
picker.onchange=async()=>{
  picker.disabled=true;
  try{await api(base+'/display-language','POST',{language:picker.value});location.reload()}
  catch(e){picker.value=document.documentElement.lang;$('#status').textContent=e.message;picker.disabled=false}
};
const renderedBodies=new WeakMap();
const sourceBody=el=>renderedBodies.get(el)?.text??el.textContent;
const translationQueue=[];
let translating=false;
const visibleBodies=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){
    visibleBodies.unobserve(entry.target);
    translationQueue.push([entry.target,renderedBodies.get(entry.target)]);
  }
  drainTranslations();
});
async function drainTranslations(){
  if(translating)return;
  translating=true;
  try{
    while(translationQueue.length){
      const [el,state]=translationQueue.shift();
      const valid=()=>el.isConnected&&renderedBodies.get(el)===state&&state.room===current;
      if(!valid())continue;
      try{
        const data=await api(base+'/conversations/'+state.room+'/translation','POST',{kind:state.kind,id:state.id});
        if(!valid()||data.original!==state.text||data.language!==state.language||data.translated===state.text)continue;
        const details=make('details'),summary=make('summary'),original=make('span'),translated=make('span');
        details.className='chatOriginal';summary.textContent=labelInLanguage('원문 보기');
        original.append(...Array.from(el.childNodes));details.append(summary,original);
        messageBody(translated,data.translated);el.replaceChildren(translated,details);
      }catch(e){
        if(valid() && (e.status===503||e.network)){
          const retry=make('button');retry.type='button';retry.className='translationError';
          retry.textContent=labelInLanguage('번역을 사용할 수 없습니다.')+' ↻';
          retry.onclick=()=>{retry.remove();visibleBodies.observe(el)};el.append(retry);
        }
      }
    }
  }finally{translating=false}
}
function localizedBody(el,text,room,kind,id,skip){
  const language=document.documentElement.lang,prev=renderedBodies.get(el);
  if(prev&&prev.text===text&&prev.language===language&&prev.skip===Boolean(skip))return;
  visibleBodies.unobserve(el);
  renderedBodies.set(el,{text,room,kind,id,language,skip:Boolean(skip)});
  el.classList.add('messageText');messageBody(el,text);
  if(!skip&&text.trim())visibleBodies.observe(el);
}
