export function rmsBrief(tenant:string){
 if(!tenant||new URLSearchParams(location.search).get("rms")!=="1")return "";
 try{
  const {date,gap}=JSON.parse(sessionStorage.getItem("rms:"+tenant)||"{}");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isInteger(gap)||gap<1||gap>92)return "";
  return "Avaliar a venda de "+gap+" diárias adicionais em "+date.split("-").reverse().join("/")+". Validar disponibilidade e propor antecipação de chegadas e extensão de estadias. Apenas planejar, sem publicar, gastar ou contatar clientes.";
 }catch{return ""}
}
