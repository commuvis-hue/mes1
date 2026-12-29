-- aifusion MES 1차·2차 + 설비 수신
create table settings(key text primary key, value text not null);
create table counters(prefix text, day date, n int not null, primary key(prefix,day));

create table users(
  id int generated always as identity primary key,
  login text not null unique, name text not null,
  role text not null check(role in('sales','planner','leader','worker','quality','store','admin')),
  pw_hash text, active boolean not null default true,
  token_version int not null default 1, fails int not null default 0, locked_until timestamptz);

create table partners(id int generated always as identity primary key, code text not null unique, name text not null,
  kind text not null check(kind in('customer','supplier')), contact text, active boolean not null default true);

create table items(id int generated always as identity primary key, code text not null unique, name text not null, spec text,
  unit text not null default 'EA', kind text not null check(kind in('product','material')),
  drawing_no text, drawing_rev text, safety_stock numeric(14,3) not null default 0 check(safety_stock>=0), active boolean not null default true);

create table bom_versions(id int generated always as identity primary key, item_id int not null references items, version int not null,
  active boolean not null default true, created_at timestamptz not null default now(), unique(item_id,version));
create unique index on bom_versions(item_id) where active;
create table bom_lines(bom_id int references bom_versions, material_id int references items, qty numeric(14,3) not null check(qty>0), primary key(bom_id,material_id));

create table routing_versions(id int generated always as identity primary key, item_id int not null references items, version int not null,
  active boolean not null default true, created_at timestamptz not null default now(), unique(item_id,version));
create unique index on routing_versions(item_id) where active;
create table routing_steps(routing_id int references routing_versions, seq int, process text not null, std_minutes numeric(10,2) not null default 0 check(std_minutes>=0),
  is_inspection boolean not null default false, primary key(routing_id,seq));

create table inspection_specs(id int generated always as identity primary key, item_id int not null references items, name text not null, unit text,
  lower numeric(14,4), upper numeric(14,4), check(lower is null or upper is null or lower<=upper), unique(item_id,name));

create table equipment(id int generated always as identity primary key, code text not null unique, name text not null, process text not null, active boolean not null default true);
create table reasons(id int generated always as identity primary key, kind text not null check(kind in('defect','pause')), name text not null, active boolean not null default true, unique(kind,name));
create table locations(id int generated always as identity primary key, code text not null unique, name text not null, is_floor boolean not null default false);

create table sales_orders(id int generated always as identity primary key, no text not null unique, partner_id int not null references partners,
  order_date date not null, memo text, cancelled_at timestamptz, created_by int references users, created_at timestamptz not null default now());
create table sales_order_lines(id int generated always as identity primary key, order_id int not null references sales_orders, item_id int not null references items,
  qty int not null check(qty>0), due_date date not null);
create index on sales_order_lines(order_id);

create table work_orders(id int generated always as identity primary key, no text not null unique, line_id int references sales_order_lines, parent_id int references work_orders,
  item_id int not null references items, qty int not null check(qty>0), bom_id int not null references bom_versions, routing_id int not null references routing_versions,
  drawing_no text, drawing_rev text, status text not null default 'planned' check(status in('planned','confirmed','released','running','paused','done','closed','cancelled')),
  priority int not null default 5 check(priority between 1 and 9), plan_start date, due_date date, version int not null default 1,
  created_by int references users, created_at timestamptz not null default now(), done_at timestamptz);
create index on work_orders(status); create index on work_orders(line_id);

create table operations(id int generated always as identity primary key, wo_id int not null references work_orders, seq int not null, process text not null,
  std_minutes numeric(10,2) not null, is_inspection boolean not null default false, equipment_id int references equipment, worker_id int references users,
  status text not null default 'waiting' check(status in('waiting','running','paused','done')), rework_in int not null default 0,
  run_from timestamptz, run_seconds int not null default 0, unique(wo_id,seq));
-- 설비 하나에서 동시에 두 작업을 진행할 수 없음
create unique index one_running_per_equipment on operations(equipment_id) where status='running';
create index on operations(worker_id);

create table operation_events(id bigint generated always as identity primary key, op_id int not null references operations, kind text not null, reason_id int references reasons,
  user_id int references users, at timestamptz not null default now());

create table production_results(id bigint generated always as identity primary key, op_id int not null references operations, worker_id int not null references users,
  equipment_id int references equipment, good int not null, defect int not null, defect_reason_id int references reasons, work_seconds int not null default 0,
  reverse_of bigint unique references production_results, memo text, at timestamptz not null default now(),
  check((reverse_of is null and good>=0 and defect>=0 and good+defect>0) or (reverse_of is not null and good<=0 and defect<=0)),
  check(defect<=0 or defect_reason_id is not null));
create index on production_results(op_id); create index on production_results(at);

create table lots(id int generated always as identity primary key, no text not null unique, item_id int not null references items, partner_id int references partners,
  wo_id int references work_orders, heat_no text, cert_url text, quality text not null default 'hold' check(quality in('hold','pass','fail')), created_at timestamptz not null default now());
create unique index on lots(wo_id) where wo_id is not null;
create index on lots(item_id);

-- 재고 원장: 추가만 가능, 합계가 현재고
create table inventory_tx(id bigint generated always as identity primary key,
  kind text not null check(kind in('receipt','issue','return','consume','produce','ship','adjust','reverse')),
  lot_id int not null references lots, location_id int not null references locations, qty numeric(14,3) not null check(qty<>0),
  ref text, memo text, user_id int references users, at timestamptz not null default now());
create index on inventory_tx(lot_id,location_id); create index on inventory_tx(at);

create table material_consumption(id bigint generated always as identity primary key, op_id int not null references operations, wo_id int not null references work_orders,
  lot_id int not null references lots, qty numeric(14,3) not null check(qty<>0), reverse_of bigint unique references material_consumption, user_id int references users, at timestamptz not null default now());
create index on material_consumption(lot_id); create index on material_consumption(wo_id);

-- 판정 당시 기준값(lower, upper)을 함께 보관
create table inspections(id bigint generated always as identity primary key, lot_id int references lots, result_id bigint references production_results,
  name text not null, unit text, lower numeric(14,4), upper numeric(14,4), value numeric(14,4), verdict text not null check(verdict in('pass','fail')), memo text,
  user_id int references users, at timestamptz not null default now());
create index on inspections(lot_id); create index on inspections(result_id);

create table nonconformities(id int generated always as identity primary key, no text not null unique, result_id bigint not null unique references production_results,
  op_id int not null references operations, wo_id int not null references work_orders, reason_id int references reasons, qty int not null check(qty>0),
  open_qty int not null check(open_qty>=0 and open_qty<=qty), voided boolean not null default false, at timestamptz not null default now());
create index on nonconformities(wo_id);
create table nc_decisions(id int generated always as identity primary key, nc_id int not null references nonconformities, kind text not null check(kind in('rework','scrap')),
  qty int not null check(qty>0), target_op_id int references operations, new_wo_id int references work_orders, memo text, user_id int references users, at timestamptz not null default now());

create table shipments(id int generated always as identity primary key, no text not null unique, order_id int not null references sales_orders, ship_date date not null, memo text,
  user_id int references users, at timestamptz not null default now());
create table shipment_lines(id int generated always as identity primary key, shipment_id int not null references shipments, line_id int not null references sales_order_lines,
  lot_id int not null references lots, qty int not null check(qty>0));
create index on shipment_lines(line_id); create index on shipment_lines(lot_id);

create table equipment_states(id bigint generated always as identity primary key, equipment_id int not null references equipment, state text not null check(state in('RUN','IDLE','STOP','ALARM')),
  started_at timestamptz not null, ended_at timestamptz, check(ended_at is null or ended_at>=started_at));
create unique index on equipment_states(equipment_id) where ended_at is null;
create index on equipment_states(equipment_id,started_at);
create table equipment_events(event_id text primary key, equipment_id int not null references equipment, state text, vals jsonb, measured_at timestamptz not null, received_at timestamptz not null default now());
create index on equipment_events(equipment_id,measured_at desc);

create table idempotency(request_id text primary key, user_id int not null, path text not null, response jsonb, at timestamptz not null default now());

create table audit_log(id bigint generated always as identity primary key, user_id int, action text not null, target text, before jsonb, after jsonb, reason text, at timestamptz not null default now());

create function forbid_change() returns trigger language plpgsql as $$ begin raise exception '% 기록은 고치거나 지울 수 없습니다', tg_table_name; end $$;
create trigger keep before update or delete on inventory_tx for each row execute function forbid_change();
create trigger keep before update or delete on production_results for each row execute function forbid_change();
create trigger keep before update or delete on material_consumption for each row execute function forbid_change();
create trigger keep before update or delete on audit_log for each row execute function forbid_change();

create view stock as select lot_id, location_id, sum(qty) qty from inventory_tx group by 1,2 having sum(qty)<>0;
-- 공정별 수량: 받은 수량(앞 공정 양품 + 재작업) - 처리한 수량
create view op_qty as
 with r as (select op_id, sum(good)::int good, sum(defect)::int defect from production_results group by 1),
 b as (select o.id, o.wo_id, o.seq, o.rework_in, coalesce(r.good,0) good, coalesce(r.defect,0) defect, w.qty from operations o join work_orders w on w.id=o.wo_id left join r on r.op_id=o.id)
 select id op_id, wo_id, seq, good, defect, qty,
  coalesce(lag(good) over(partition by wo_id order by seq), qty)+rework_in as input,
  coalesce(lag(good) over(partition by wo_id order by seq), qty)+rework_in-good-defect as avail from b;

insert into locations(code,name,is_floor) values('WH','자재창고',false),('FLOOR','현장',true),('FG','완제품창고',false);
insert into reasons(kind,name) values('defect','치수 불량'),('defect','용접 불량'),('defect','가공 불량'),('defect','소재 불량'),('defect','외관 불량'),
 ('pause','설비 고장'),('pause','자재 부족'),('pause','품질 확인'),('pause','도면 확인'),('pause','교대·휴식');
