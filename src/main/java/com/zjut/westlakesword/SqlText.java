package com.zjut.westlakesword;

import java.util.Map;

public class SqlText {
  public static String sql(Map<String,Object> command) {
    return (String) command.get("sql");
  }
}
