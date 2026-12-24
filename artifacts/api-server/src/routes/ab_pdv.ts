import { Router, type IRouter, type Request, type Response } from "express";
import { z } from "zod/v4";
import { hotelTransaction } from "../lib/hotel-http.js";
import { ensureHotelFolio, refreshHotelFolio } from "../lib/hotel-folio.js";
import { abAllowed } from "../lib/ab/escopo.js";
import { resolveRouteTenant } from "../lib/resolve-route-tenant.js";
import { exigir, ErroPdv, podePdv, resumirTurno, totalPdv } from "../lib/ab/pdv.js";
import { quantidadeNaUnidadeDoInsumo } from "../lib/ab/comprado-custo.js";

const router:IRouter=Router();
const rota="/tenants/:tenantId/ab/pdv";
const id=z.string().trim().min(1).max(128);
const dinheiro=z.number().int().min(0).max(1000000000);
const motivo=z.string().trim().min(5).max(200);
const destino=z.enum(["cozinha","bar"]);
const referencia=z.string().trim().min(3).max(90);
const comando=z.discriminatedUnion("acao",[
  z.object({acao:z.literal("produto"),origem:z.enum(["insumo","ficha"]),origemId:id,local:id,destino,
    nome:z.string().trim().min(2).max(90),preco:dinheiro.positive(),unidade:z.enum(["g","ml","un"]),consumo:z.number().positive().max(100000)}),
  z.object({acao:z.literal("inativar"),id}),
  z.object({acao:z.literal("abrir"),abertura:dinheiro}),
  z.object({acao:z.literal("fechar"),id,contado:dinheiro,motivo:motivo.optional()}),
  z.object({acao:z.literal("pedido"),turno:id,mesa:z.string().trim().min(1).max(60),reserva:id.optional(),
    itens:z.array(z.object({id,quantidade:z.number().int().positive().max(999),preco:dinheiro.positive()})).min(1).max(60)}),
  z.object({acao:z.literal("imprimir"),id,destino:z.enum(["cozinha","bar","cliente"]),reimpressao:z.boolean()}),
  z.object({acao:z.literal("pagar"),id,meio:z.enum(["dinheiro","pix","debito","credito","quarto"]),
    recibo:referencia.optional(),desconto:dinheiro,taxa:z.number().int().min(0).max(10000),gorjeta:dinheiro,total:dinheiro,motivo:motivo.optional()}),
  z.object({acao:z.literal("cancelar"),id,motivo,retornar:z.boolean(),comprovante:referencia.optional(),cancelamentoFiscal:referencia.optional()}),
  z.object({acao:z.literal("fiscal"),id,documento:referencia}),
]);
type Cmd=z.infer<typeof comando>;
type Query=(sql:string,...args:unknown[])=>Promise<any[]>;
type Mov={local:string;insumo:string;unidade:string;quantidade:number};
async function baixar(q:Query, itens:any[], pedido:string, usuario:string){
  const mapa=new Map<string,Mov>();
  for(const i of itens){
    const linhas=i.origem==="insumo"?[{insumo:i.origem_id,unidade:i.unidade,qtd:i.consumo}]:
      await q(`SELECT l.insumo_id AS insumo,l.unidade_base AS unidade,l.quantidade_por_porcao*l.fator_correcao AS qtd
      FROM ab_fichas_tecnicas f JOIN ab_ficha_insumos l ON l.tenant_id=f.tenant_id AND l.ficha_id=f.id
      WHERE f.tenant_id=$1 AND f.id=$2 AND f.ativo AND f.status='validada' AND f.peso_porcao_g>0 AND f.rendimento_porcoes>1`,i.origem_id);
    exigir(linhas.length,"Revise a ficha de "+i.nome+".");
    for(const l of linhas){
      exigir(l.insumo && Number(l.qtd)>0,"Vincule os ingredientes de "+i.nome+".");
      const k=JSON.stringify([i.local_id,l.insumo]);
      const m=mapa.get(k)??{local:i.local_id,insumo:l.insumo,unidade:l.unidade,quantidade:0};
      exigir(m.unidade===l.unidade,"Unidades incompatíveis na mesma ficha.");
      m.quantidade+=Number(l.qtd)*i.quantidade;
      mapa.set(k,m);
    }
  }
  const movs=[...mapa.values()].sort((a,b)=>a.local.localeCompare(b.local)||a.insumo.localeCompare(b.insumo));
  for(const m of movs){
    m.quantidade=Number(m.quantidade.toFixed(4));
    const [s]=await q(`SELECT s.quantidade,i.nome,i.unidade FROM ab_estoque_insumos s
      JOIN insumos i ON i.tenant_id=s.tenant_id AND i.id=s.insumo_id
      JOIN hotel_stock_locations h ON h.tenant_id=s.tenant_id AND h.id=s.location_id AND h.active
      WHERE s.tenant_id=$1 AND s.location_id=$2 AND s.insumo_id=$3 FOR UPDATE OF s`,m.local,m.insumo);
    exigir(s && m.quantidade>0 && quantidadeNaUnidadeDoInsumo(1,m.unidade,s.unidade)===1,
      "Confira o saldo e a unidade base do insumo no local de saída. O PDV exige g, ml ou un.");
    const [r]=await q(`SELECT COALESCE(sum(quantidade),0) AS reservado FROM ab_estoque_reservas
      WHERE tenant_id=$1 AND location_id=$2 AND insumo_id=$3 AND status='ativa' AND (expira_em IS NULL OR expira_em>now())`,m.local,m.insumo);
    exigir(Number(s.quantidade)-Number(r.reservado)+1e-8>=m.quantidade,"Saldo livre insuficiente para "+s.nome+".");
    await mover(q,m,pedido,usuario,false);
  }
  return movs;
}
async function mover(q:Query,m:Mov,pedido:string,usuario:string,retorno:boolean){
  const [s]=await q(`UPDATE ab_estoque_insumos SET quantidade=quantidade+$4,updated_at=now()
    WHERE tenant_id=$1 AND location_id=$2 AND insumo_id=$3 AND quantidade+$4>=0 RETURNING id`,m.local,m.insumo,retorno?m.quantidade:-m.quantidade);
  exigir(s,"Saldo indisponível. Confira o inventário.");
  await q(`INSERT INTO ab_estoque_movimentos(tenant_id,location_id,insumo_id,tipo,direcao,quantidade,unidade,referencia,idempotency_key,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,m.local,m.insumo,retorno?"reversao":"consumo",retorno?"entrada":"saida",
    m.quantidade,m.unidade,pedido,JSON.stringify(["pdv",pedido,m.local,m.insumo,retorno]),usuario);
}
async function quarto(q:Query,client:any,tenant:string,usuario:string,reserva:string,pedido:string,centavos:number,estorno=false){
  const [r]=await q("SELECT id,currency FROM hotel_reservations WHERE tenant_id=$1 AND id=$2 AND status='checked_in' FOR UPDATE",reserva);
  exigir(r && r.currency==="BRL","Hospedagem indisponível para lançamento em reais.");
  await ensureHotelFolio(client,tenant,reserva,usuario,"BRL");
  const [f]=await q("SELECT id FROM hotel_folios WHERE tenant_id=$1 AND reservation_id=$2 AND status='open' AND currency='BRL' FOR UPDATE",reserva);
  exigir(f,"Conta do quarto fechada.");
  const idItem=crypto.randomUUID();
  await q(`INSERT INTO hotel_folio_items(tenant_id,id,folio_id,kind,description,service_date,quantity,unit_amount,total_amount,created_by)
    VALUES($1,$2,$3,$4,$5,(now() AT TIME ZONE 'America/Sao_Paulo')::date,1,$6,$7,$8)`,idItem,f.id,estorno?"discount":"extra",
    (estorno?"Estorno A&B ":"Consumo A&B ")+pedido,centavos/100,(estorno?-1:1)*centavos/100,usuario);
  await refreshHotelFolio(client,tenant,f.id);
  return idItem;
}
async function consultar(q:Query,perfil:string){
  const [turno]=await q("SELECT * FROM ab_pdv_turnos WHERE tenant_id=$1 AND fechado_em IS NULL");
  const pedidos=turno?await q("SELECT * FROM ab_pdv_pedidos WHERE tenant_id=$1 AND turno=$2 ORDER BY criado_em DESC",turno.id):[];
  const admin=perfil==="admin", financeiro=admin||perfil==="caixa"||perfil==="auditor";
  const produtos=await q("SELECT * FROM ab_pdv_produtos WHERE tenant_id=$1 AND ativo ORDER BY nome");
  const locais=admin?await q("SELECT id,name FROM hotel_stock_locations WHERE tenant_id=$1 AND active ORDER BY name"):[];
  const origens=admin?await q(`SELECT 'insumo' AS origem,id,nome,unidade FROM insumos WHERE tenant_id=$1
    UNION ALL SELECT 'ficha',id,nome,'un' FROM ab_fichas_tecnicas WHERE tenant_id=$1 AND ativo AND status='validada' ORDER BY nome`):[];
  const quartos=podePdv(perfil,"pedido")?await q(`SELECT r.id,h.code FROM hotel_reservations r JOIN hotel_rooms h
    ON h.tenant_id=r.tenant_id AND h.id=r.room_id WHERE r.tenant_id=$1 AND r.status='checked_in' AND r.currency='BRL' ORDER BY h.code`):[];
  const historico=financeiro?await q("SELECT id,aberto_em,fechado_em,contado,resumo FROM ab_pdv_turnos WHERE tenant_id=$1 AND fechado_em IS NOT NULL ORDER BY fechado_em DESC LIMIT 20"):[];
  const eventos=admin||perfil==="auditor"?await q("SELECT usuario,acao,alvo,instante,dados->>'motivo' AS motivo FROM ab_pdv_eventos WHERE tenant_id=$1 ORDER BY instante DESC LIMIT 100"):[];
  return {perfil,produtos,locais,origens,quartos,historico,eventos,turno:turno?.id??null,
    resumo:turno&&financeiro?resumirTurno(turno.abertura,pedidos):null,
    pedidos:financeiro?pedidos:pedidos.filter(p=>p.situacao==="enviado").map(({id,mesa,itens,situacao}:any)=>({id,mesa,itens,situacao}))};
}
async function executar(q:Query,c:Cmd,ctx:{client:any;tenant:string;usuario:string;perfil:string;chave:string}){
  const {client,tenant,usuario,perfil,chave}=ctx;
  const alvo="id" in c?c.id:chave;
  if(c.acao==="produto"){
    const [local]=await q("SELECT id FROM hotel_stock_locations WHERE tenant_id=$1 AND id=$2 AND active",c.local);
    exigir(local,"Selecione um estoque ativo.");
    if(c.origem==="insumo"){
      const [i]=await q("SELECT unidade FROM insumos WHERE tenant_id=$1 AND id=$2",c.origemId);
      exigir(i&&quantidadeNaUnidadeDoInsumo(1,c.unidade,i.unidade)===1,"Confira a unidade base do insumo.");
    }else{
      const [f]=await q("SELECT id FROM ab_fichas_tecnicas WHERE tenant_id=$1 AND id=$2 AND ativo AND status='validada' AND peso_porcao_g>0 AND rendimento_porcoes>1",c.origemId);
      exigir(f,"Valide peso e rendimento da ficha.");
    }
    await q(`INSERT INTO ab_pdv_produtos(tenant_id,id,nome,origem,origem_id,destino,local_id,preco,unidade,consumo)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,chave,c.nome,c.origem,c.origemId,c.destino,c.local,c.preco,c.unidade,c.origem==="ficha"?1:c.consumo);
  }else if(c.acao==="inativar"){
    exigir((await q("UPDATE ab_pdv_produtos SET ativo=false WHERE tenant_id=$1 AND id=$2 AND ativo RETURNING id",c.id)).length,"Produto já inativo.");
  }else if(c.acao==="abrir"){
    await q("INSERT INTO ab_pdv_turnos(tenant_id,id,abertura) VALUES($1,$2,$3)",chave,c.abertura);
  }else{
    const [t]=await q("SELECT * FROM ab_pdv_turnos WHERE tenant_id=$1 AND fechado_em IS NULL FOR UPDATE");
    exigir(t,"Abra um turno de caixa.");
    if(c.acao==="fechar"){
      exigir(t.id===c.id,"Turno alterado. Atualize.");
      const pedidos=await q("SELECT * FROM ab_pdv_pedidos WHERE tenant_id=$1 AND turno=$2",t.id);
      const resumo=resumirTurno(t.abertura,pedidos);
      exigir(!resumo.abertos,"Há comandas em aberto.");
      exigir(resumo.esperado===c.contado||c.motivo,"Justifique a diferença de caixa.");
      await q("UPDATE ab_pdv_turnos SET fechado_em=now(),contado=$3,resumo=$4 WHERE tenant_id=$1 AND id=$2",t.id,c.contado,
        JSON.stringify({...resumo,diferenca:c.contado-resumo.esperado,semDocumento:pedidos.filter(p=>p.situacao==="pago"&&!p.documento).length}));
    }else if(c.acao==="pedido"){
      exigir(t.id===c.turno,"Turno alterado.");
      if(c.reserva){
        const [r]=await q("SELECT id FROM hotel_reservations WHERE tenant_id=$1 AND id=$2 AND status='checked_in' AND currency='BRL' FOR UPDATE",c.reserva);
        exigir(r,"Hospedagem indisponível.");
      }
      const produtos=await q("SELECT * FROM ab_pdv_produtos WHERE tenant_id=$1 AND ativo AND id=ANY($2::text[]) FOR SHARE",c.itens.map(i=>i.id));
      const itens=c.itens.map(i=>{
        const p=produtos.find(p=>p.id===i.id);
        exigir(p&&p.preco===i.preco,"Preço ou item alterado. Confira o cardápio.");
        return {...p,quantidade:i.quantidade};
      });
      const valores=totalPdv(itens);
      const movimentos=await baixar(q,itens,chave,usuario);
      await q(`INSERT INTO ab_pdv_pedidos(tenant_id,id,turno,mesa,reserva,itens,movimentos,valores) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        chave,t.id,c.mesa.replace(/\s+/g," "),c.reserva??null,JSON.stringify(itens),JSON.stringify(movimentos),JSON.stringify(valores));
    }else{
      const [p]=await q("SELECT * FROM ab_pdv_pedidos WHERE tenant_id=$1 AND id=$2 AND turno=$3 FOR UPDATE",c.id,t.id);
      exigir(p,"Comanda ausente neste turno.");
      if(c.acao==="imprimir"){
        exigir(c.destino==="cliente"?p.situacao==="pago"&&perfil!=="cozinha":p.situacao==="enviado"&&p.itens.some((i:any)=>i.destino===c.destino),"Via indisponível.");
        const [antes]=await q("SELECT chave FROM ab_pdv_eventos WHERE tenant_id=$1 AND alvo=$2 AND acao='imprimir' AND dados->>'destino'=$3 LIMIT 1",c.id,c.destino);
        exigir(Boolean(antes)===c.reimpressao,antes?"Via já solicitada. Escolha reimpressão.":"Solicite a primeira via.");
      }else if(c.acao==="pagar"){
        exigir(p.situacao==="enviado","Comanda já encerrada.");
        exigir(!c.desconto||(perfil==="admin"&&c.motivo),"Desconto exige administrador e motivo.");
        exigir(c.meio==="dinheiro"||c.meio==="quarto"||c.recibo,"Informe a referência da transação confirmada.");
        const v=totalPdv(p.itens,c.desconto,c.taxa,c.gorjeta);
        exigir(v.total===c.total,"Total alterado. Confira o fechamento.");
        exigir(c.meio!=="quarto"||p.reserva,"Não há hospedagem vinculada à comanda.");
        const lancamento=c.meio==="quarto"?await quarto(q,client,tenant,usuario,p.reserva,c.id,v.total):null;
        await q("UPDATE ab_pdv_pedidos SET situacao='pago',pago_em=now(),valores=$3,meio=$4,recibo=$5,lancamento=$6 WHERE tenant_id=$1 AND id=$2",
          c.id,JSON.stringify(v),c.meio,c.recibo??null,lancamento);
      }else if(c.acao==="fiscal"){
        exigir(p.situacao==="pago"&&!p.documento,"Confira a situação e a referência fiscal.");
        await q("UPDATE ab_pdv_pedidos SET documento=$3 WHERE tenant_id=$1 AND id=$2",c.id,c.documento);
      }else{
        exigir(p.situacao==="pago"||p.situacao==="enviado","Comanda já revertida.");
        exigir(!p.documento||c.cancelamentoFiscal,"Informe o protocolo de cancelamento fiscal.");
        exigir(!p.recibo||c.comprovante,"Informe a referência do estorno confirmado.");
        const reversao=p.lancamento?await quarto(q,client,tenant,usuario,p.reserva,c.id,p.valores.total,true):null;
        if(c.retornar)for(const m of p.movimentos)await mover(q,m,c.id,usuario,true);
        await q("UPDATE ab_pdv_pedidos SET situacao=$3,revertido_em=now(),reversao=$4,cancelamento_fiscal=$5 WHERE tenant_id=$1 AND id=$2",
          c.id,p.situacao==="pago"?"estornado":"cancelado",reversao,c.cancelamentoFiscal??null);
      }
    }
  }
  await q("INSERT INTO ab_pdv_eventos(tenant_id,chave,usuario,acao,alvo,dados) VALUES($1,$2,$3,$4,$5,$6)",chave,usuario,c.acao,alvo,JSON.stringify(c));
  return {alvo};
}
async function atender(req:Request,res:Response){
  const tenant=resolveRouteTenant(req);
  if(!tenant||!abAllowed(req,tenant))return res.status(403).json({error:"Acesso negado."});
  if(!process.env.AB_PDV_TENANTS?.split(",").includes(tenant))return res.status(404).json({error:"PDV não habilitado nesta unidade."});
  const usuario=req.user!.sub!;
  const escrita=req.method==="POST";
  const input=z.object({chave:z.string().uuid(),comando}).safeParse(req.body);
  if(escrita&&!input.success)return res.status(422).json({error:"Confira os valores, campos e identificadores da operação."});
  try{
    const result=await hotelTransaction(tenant,async client=>{
      const q:Query=async(sql,...args)=>(await client.query(sql,[tenant,...args])).rows;
      const perfil=abAllowed(req,tenant,true)?"admin":(await q("SELECT perfil FROM ab_pdv_perfis WHERE tenant_id=$1 AND usuario=$2",usuario))[0]?.perfil;
      if(!podePdv(perfil,escrita&&input.success?input.data.comando.acao:"ler"))return null;
      if(!escrita||!input.success)return consultar(q,perfil);
      const {chave,comando:c}=input.data;
      await q("SELECT pg_advisory_xact_lock(hashtextextended('ab:pdv:'||$1::text,0))");
      const [antigo]=await q("SELECT alvo,usuario,dados=$3::jsonb AS igual FROM ab_pdv_eventos WHERE tenant_id=$1 AND chave=$2",chave,JSON.stringify(c));
      if(antigo){
        exigir(antigo.usuario===usuario&&antigo.igual,"Operação já utilizada com outros dados.");
        return {alvo:antigo.alvo,repetido:true};
      }
      return executar(q,c,{client,tenant,usuario,perfil,chave});
    });
    return result?res.json(result):res.status(403).json({error:"Perfil sem acesso a esta operação."});
  }catch(e:any){
    if(e instanceof ErroPdv)return res.status(409).json({error:e.message});
    if(e?.code==="23505")return res.status(409).json({error:"Mesa, turno, produto ou comprovante já registrado. Atualize a lista."});
    console.error("[ab-pdv]",e?.code);
    return res.status(500).json({error:"Não foi possível concluir. Confira a comanda antes de repetir."});
  }
}
router.get(rota,atender);
router.post(rota,atender);
export default router;
