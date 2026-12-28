package com.zjut.westlakesword;

import java.util.*;
import org.apache.ibatis.annotations.*;

/** 内部SQL映射入口；语句来自源码，值全部使用MyBatis参数绑定。 */
@Mapper
public interface SqlMapper {
  @SelectProvider(type=SqlText.class, method="sql")
  List<Map<String,Object>> rows(Map<String,Object> command);

  @UpdateProvider(type=SqlText.class, method="sql")
  int write(Map<String,Object> command);
}
