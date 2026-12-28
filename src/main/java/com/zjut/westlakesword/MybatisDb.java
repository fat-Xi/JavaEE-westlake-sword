package com.zjut.westlakesword;

import java.util.*;
import org.springframework.stereotype.Component;

/** 迁移适配层：保留现有业务SQL与调用签名，执行交给MyBatis Mapper。 */
@Component
public class MybatisDb {
  private final SqlMapper mapper;
  @org.springframework.beans.factory.annotation.Autowired
  public MybatisDb(SqlMapper mapper) { this.mapper=mapper; }
  // 仅供不连接数据库的业务单元测试覆盖方法。
  public MybatisDb() { this.mapper=null; }

  static Map<String,Object> command(String sql,Object... args) {
    var values=new HashMap<String,Object>();
    var out=new StringBuilder();
    char quote=0; int index=0;
    for(int i=0;i<sql.length();i++) {
      char c=sql.charAt(i);
      if(quote!=0) {
        out.append(c);
        if(c=='\\' && i+1<sql.length()) out.append(sql.charAt(++i));
        else if(c==quote) {
          if(i+1<sql.length() && sql.charAt(i+1)==quote)out.append(sql.charAt(++i));
          else quote=0;
        }
      } else if(c=='\'' || c=='"' || c=='`') {quote=c;out.append(c);}
      else if(c=='?') {
        if(index>=args.length)throw new IllegalArgumentException("SQL参数不足");
        String key="p"+index;values.put(key,args[index++]);out.append("#{").append(key).append("}");
      } else out.append(c);
    }
    if(index!=args.length)throw new IllegalArgumentException("SQL参数过多");
    values.put("sql",out.toString());return values;
  }

  public List<Map<String,Object>> queryForList(String sql,Object... args) {
    var rows=mapper.rows(command(sql,args));
    for(var row:rows)row.replaceAll((key,value)-> value instanceof java.sql.Timestamp t?t.toLocalDateTime():value);
    return rows;
  }
  public <T> List<T> queryForList(String sql,Class<T> type,Object... args) {
    return queryForList(sql,args).stream().map(row->convert(row.isEmpty()?null:row.values().iterator().next(),type)).toList();
  }
  public <T> T queryForObject(String sql,Class<T> type,Object... args) {
    var rows=queryForList(sql,args);
    if(rows.size()!=1)throw new IllegalStateException("查询需要恰好一行，实际："+rows.size());
    Object value=rows.get(0).isEmpty()?null:rows.get(0).values().iterator().next();
    return convert(value,type);
  }
  static <T> T convert(Object value,Class<T> type) {
    if(value==null)return null;
    if(type==String.class)return type.cast(String.valueOf(value));
    if(value instanceof Number n) {
      if(type==Long.class)return type.cast(n.longValue());
      if(type==Integer.class)return type.cast(n.intValue());
      if(type==Double.class)return type.cast(n.doubleValue());
    }
    return type.cast(value);
  }
  public int update(String sql,Object... args) { return mapper.write(command(sql,args)); }
  public void execute(String sql) { mapper.write(command(sql)); }
}
