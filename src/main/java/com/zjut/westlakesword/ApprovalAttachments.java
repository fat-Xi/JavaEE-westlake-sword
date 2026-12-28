package com.zjut.westlakesword;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.hslf.usermodel.HSLFSlideShow;
import org.apache.poi.sl.extractor.SlideShowExtractor;
import org.apache.poi.xslf.usermodel.XMLSlideShow;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** 只读取平台已保存的附件。远程链接交给管理员核实。 */
@Component
class ApprovalAttachments {
  private static final int MAX_TEXT = 16000;
  private static final int MAX_IMAGES = 12;
  private static final int MAX_IMAGE_INPUT = 24_000_000;
  private static final Set<String> IMAGE_FIELDS = Set.of("images","image","cover","poster","posters");
  private final Store store;
  private final Path root;

  ApprovalAttachments(Store store,@Value("${app.upload:uploads}") String directory) {
    this.store=store;
    this.root=Path.of(directory).toAbsolutePath().normalize();
  }

  record Readable(String text,List<String> images,List<String> labels) {}

  Readable read(String type,long id,Map<String,Object> row,JsonNode imageData,JsonNode payload) throws IOException {
    var images=new ArrayList<String>();
    collect(imageData,images,true);
    collect(payload,images,false);
    StringBuilder text=new StringBuilder();
    var labels=new ArrayList<String>();
    if ("request".equals(type)) {
      var files=store.db.queryForList(
        "SELECT id,name,path,size,data FROM request_files WHERE request_id=? ORDER BY id LIMIT 13",id);
      if (files.size()>12) throw new IOException("too_many_files");
      for (var file : files) {
        String name=Objects.toString(file.get("name"),"");
        byte[] data=bytes(file);
        String excerpt=extract(name,data,images);
        labels.add("文件 "+name);
        if (!excerpt.isBlank()) text.append("\n【").append(name).append("】\n").append(excerpt);
        if (text.length()>MAX_TEXT) throw new IOException("document_too_long");
      }
    }
    if (images.size()>MAX_IMAGES || images.stream().mapToLong(String::length).sum()>MAX_IMAGE_INPUT)
      throw new IOException("too_many_images");
    for (int index=0;index<images.size();index++) labels.add("图片 "+(index+1));
    return new Readable(text.toString(),List.copyOf(images),List.copyOf(labels));
  }

  private void collect(JsonNode node,List<String> images,boolean imageField) throws IOException {
    if (node==null || node.isNull() || node.isMissingNode()) return;
    if (node.isString() && imageField) {
      String value=node.asText();
      if (value.isBlank()) return;
      if (!value.startsWith("data:image/png;base64,") && !value.startsWith("data:image/jpeg;base64,"))
        throw new IOException("external_image");
      if (!images.contains(value)) images.add(value);
    } else if (node.isArray()) {
      for (var child : node) collect(child,images,imageField);
    } else if (node.isObject()) {
      for (var property : node.properties())
        collect(property.getValue(),images,IMAGE_FIELDS.contains(property.getKey()));
    }
  }

  private byte[] bytes(Map<String,Object> file) throws IOException {
    if (Store.num(file,"size")>20_000_000) throw new IOException("file_too_large");
    if (file.get("data") instanceof byte[] data && data.length<=20_000_000) return data;
    String key=Objects.toString(file.get("path"),"");
    if (!key.matches("[a-fA-F0-9-]{36}\\.[A-Za-z0-9]+")) throw new IOException("invalid_path");
    Path path=root.resolve(key);
    if (!Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS) || Files.size(path)>20_000_000)
      throw new IOException("unavailable_file");
    return Files.readAllBytes(path);
  }

  private String extract(String name,byte[] data,List<String> images) throws IOException {
    var in=new ByteArrayInputStream(data);
    String extension=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
    String result=switch (extension) {
      case "txt" -> StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(data)).toString();
      case "pdf" -> pdf(data,images);
      case "docx" -> {
        try (var document=new XWPFDocument(in); var extractor=new XWPFWordExtractor(document)) {
          for (var picture : document.getAllPictures()) addPicture(picture.getData(),picture.getPictureTypeEnum().contentType,images);
          yield extractor.getText();
        }
      }
      case "pptx" -> {
        try (var slides=new XMLSlideShow(in); var extractor=new SlideShowExtractor<>(slides)) {
          for (var picture : slides.getPictureData()) addPicture(picture.getData(),picture.getContentType(),images);
          yield extractor.getText();
        }
      }
      case "ppt" -> {
        try (var slides=new HSLFSlideShow(in); var extractor=new SlideShowExtractor<>(slides)) {
          for (var picture : slides.getPictureData()) addPicture(picture.getData(),picture.getContentType(),images);
          yield extractor.getText();
        }
      }
      default -> throw new IOException("unsupported_file");
    };
    if (result.isBlank() && !extension.equals("pdf")) throw new IOException("empty_document");
    return result;
  }

  private void addPicture(byte[] data,String mime,List<String> images) throws IOException {
    if (!Set.of("image/png","image/jpeg").contains(mime) || data.length>4_000_000)
      throw new IOException("unsupported_document_image");
    images.add("data:"+mime+";base64,"+Base64.getEncoder().encodeToString(data));
  }

  private String pdf(byte[] data,List<String> images) throws IOException {
    try (var document=Loader.loadPDF(data)) {
      int pages=document.getNumberOfPages();
      if (pages<1 || pages>12) throw new IOException("pdf_page_limit");
      var renderer=new PDFRenderer(document);
      for (int page=0;page<pages;page++) {
        var box=document.getPage(page).getCropBox();
        float extent=Math.max(box.getWidth(),box.getHeight());
        if (!Float.isFinite(extent) || extent<=0) throw new IOException("invalid_pdf_page");
        var buffer=new ByteArrayOutputStream();
        ImageIO.write(renderer.renderImage(page,Math.min(1.5f,1400/extent)),"png",buffer);
        addPicture(buffer.toByteArray(),"image/png",images);
      }
      return new PDFTextStripper().getText(document);
    }
  }
}
